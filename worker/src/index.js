// Strictly password-gated Cloudflare Worker for sharing the 3D diary with live multilingual AI.
// Security model:
// - NO endpoint exposes diary entries, chapters, or AI replies without a valid password-derived HMAC session token.
// - Constant-time HMAC comparison prevents timing side-channel leaks.
// - Per-IP brute-force throttle blocks repeated wrong password guesses.
// - Uses @cf/baai/bge-m3 for EN/Telugu/Tenglish semantic search and @cf/meta/llama-3.1-8b-instruct for third-person replies.

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILS = 6;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const failTracker = new Map();

function b64urlEncode(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacBytes(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function verifyPassword(input, expected, secret) {
  if (!input || !expected || !secret) return false;
  const hA = await hmacBytes(secret, `pw:${String(input)}`);
  const hB = await hmacBytes(secret, `pw:${String(expected)}`);
  return constantTimeEqual(hA, hB);
}

async function issueSessionToken(secret) {
  const exp = Date.now() + TOKEN_TTL_MS;
  const nonce = b64urlEncode(crypto.getRandomValues(new Uint8Array(12)));
  const payload = b64urlEncode(new TextEncoder().encode(JSON.stringify({ exp, nonce })));
  const sig = b64urlEncode(await hmacBytes(secret, payload));
  return { token: `${payload}.${sig}`, exp };
}

async function verifySessionToken(authHeader, secret) {
  if (!authHeader || !authHeader.startsWith('Bearer ') || !secret) return false;
  const raw = authHeader.slice(7).trim();
  const parts = raw.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  try {
    const expectedSig = await hmacBytes(secret, payload);
    const providedSig = b64urlDecode(sig);
    if (!constantTimeEqual(expectedSig, providedSig)) return false;
    const obj = JSON.parse(new TextDecoder().decode(b64urlDecode(payload)));
    return typeof obj?.exp === 'number' && obj.exp > Date.now();
  } catch {
    return false;
  }
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowList = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const matchesOrigin = (o) =>
    allowList.some((pattern) => {
      if (pattern === o) return true;
      // Support safe subdomain wildcards like https://*.3d-diary-5hk.pages.dev
      if (pattern.includes('*.')) {
        const re = new RegExp(
          '^' +
            pattern
              .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
              .replace('*\\.', '[a-z0-9-]+\\.') +
            '$',
          'i'
        );
        return re.test(o);
      }
      return false;
    });
  const allowedOrigin = matchesOrigin(origin) ? origin : allowList[0] || '';
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
}

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = failTracker.get(ip);
  if (!rec || now - rec.firstAt > FAIL_WINDOW_MS) return { blocked: false };
  if (rec.count >= MAX_FAILS) {
    const retrySec = Math.ceil((FAIL_WINDOW_MS - (now - rec.firstAt)) / 1000);
    return { blocked: true, retrySec };
  }
  return { blocked: false };
}

function recordFailure(ip) {
  const now = Date.now();
  const rec = failTracker.get(ip);
  if (!rec || now - rec.firstAt > FAIL_WINDOW_MS) {
    failTracker.set(ip, { count: 1, firstAt: now });
  } else {
    rec.count += 1;
  }
}

function clearFailures(ip) {
  failTracker.delete(ip);
}

function cosineSim(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d > 1e-9 ? dot / d : 0;
}

function extractIsoDateHint(q) {
  const m = String(q || '').match(/\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (!m) return null;
  return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
}

export default {
  async fetch(request, env) {
    const cors = getCorsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

    if (!env.DIARY_PASSWORD || !env.SESSION_SECRET) {
      return json({ error: 'Worker secrets DIARY_PASSWORD and SESSION_SECRET are not configured.' }, 503, cors);
    }

    // 1. Public unlock endpoint (strictly rate-limited + constant-time check!)
    if (path === '/api/unlock' && request.method === 'POST') {
      const rl = checkRateLimit(ip);
      if (rl.blocked) {
        return json({ error: `Too many wrong passwords. Try again in ${rl.retrySec}s.` }, 429, cors);
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid request.' }, 400, cors);
      }
      const ok = await verifyPassword(body?.password, env.DIARY_PASSWORD, env.SESSION_SECRET);
      if (!ok) {
        recordFailure(ip);
        return json({ error: 'Wrong password.' }, 401, cors);
      }
      clearFailures(ip);
      const session = await issueSessionToken(env.SESSION_SECRET);
      return json({ ok: true, ...session }, 200, cors);
    }

    // ---------- EVERY ROUTE BELOW REQUIRES A VALID PASSWORD SESSION TOKEN ----------
    const authorized = await verifySessionToken(request.headers.get('Authorization'), env.SESSION_SECRET);
    if (!authorized) {
      return json({ error: 'Locked. Enter password first.' }, 401, cors);
    }

    if (path === '/api/status' && request.method === 'GET') {
      const raw = await env.DIARY_KV.get('archive:v1');
      const data = raw ? JSON.parse(raw) : { entries: [], chapters: [] };
      return json(
        {
          ok: true,
          entries: data.entries?.length || 0,
          chapters: data.chapters?.length || 0,
          chatModel: env.CHAT_MODEL,
        },
        200,
        cors
      );
    }

    // Upload curated archive + Life Chapter Cards (automatically embeds via @cf/baai/bge-m3!)
    if (path === '/api/upload' && request.method === 'POST') {
      const payload = await request.json();
      const rawEntries = Array.isArray(payload?.entries) ? payload.entries.slice(0, 600) : [];
      const chapters = Array.isArray(payload?.chapters) ? payload.chapters.slice(0, 40) : [];
      const embedModel = env.EMBED_MODEL || '@cf/baai/bge-m3';

      const entries = [];
      for (const e of rawEntries) {
        const clean = {
          id: String(e.id || entries.length),
          date: String(e.date || '').slice(0, 10),
          era: String(e.era || ''),
          source: String(e.source || 'diary'),
          title: String(e.title || '').slice(0, 140),
          body: String(e.body || '').slice(0, 1400),
        };
        if (!clean.title && !clean.body) continue;
        try {
          const emb = await env.AI.run(embedModel, { text: [`${clean.date} ${clean.era} ${clean.title}\n${clean.body}`] });
          if (Array.isArray(emb?.data?.[0])) clean.vector = emb.data[0];
        } catch {
          // Keep entry even if embedding quota hit
        }
        entries.push(clean);
      }

      await env.DIARY_KV.put('archive:v1', JSON.stringify({ entries, chapters, updatedAt: new Date().toISOString() }));
      return json({ ok: true, storedEntries: entries.length, storedChapters: chapters.length }, 200, cors);
    }

    // Ask the locked life-archive AI (returns concise natural third-person prose!)
    if (path === '/api/ask' && request.method === 'POST') {
      const body = await request.json();
      const question = String(body?.question || '').trim().slice(0, 600);
      const history = Array.isArray(body?.history) ? body.history.slice(-3) : [];
      if (!question) return json({ error: 'Empty question.' }, 400, cors);

      const raw = await env.DIARY_KV.get('archive:v1');
      const archive = raw ? JSON.parse(raw) : { entries: [], chapters: [] };
      const entries = archive.entries || [];
      const chapters = archive.chapters || [];

      let qVec = null;
      try {
        const emb = await env.AI.run(env.EMBED_MODEL || '@cf/baai/bge-m3', { text: [question] });
        if (Array.isArray(emb?.data?.[0])) qVec = emb.data[0];
      } catch {
        qVec = null;
      }

      const dateHint = extractIsoDateHint(question);
      const qWords = question.toLowerCase().split(/\W+/).filter((w) => w.length >= 3);

      const scored = entries
        .map((e) => {
          let s = 0;
          if (dateHint && e.date === dateHint) s += 30;
          const hay = `${e.date} ${e.era} ${e.title} ${e.body}`.toLowerCase();
          for (const w of qWords) if (hay.includes(w)) s += 1.6;
          if (qVec && Array.isArray(e.vector)) s += cosineSim(qVec, e.vector) * 14.0;
          return { entry: e, score: s };
        })
        .filter((r) => r.score > 0.8)
        .sort((a, b) => b.score - a.score)
        .slice(0, 4);

      const ctxParts = [];
      if (chapters.length > 0) {
        ctxParts.push(
          'Life Chapter Context:\n' +
            chapters.slice(0, 6).map((c) => `- ${c.title}: ${c.summary}`).join('\n')
        );
      }
      if (scored.length > 0) {
        ctxParts.push(
          scored
            .map(
              (m, i) =>
                `[Source ${i + 1} · ${m.entry.source}] ${m.entry.date} ${m.entry.title}\n${m.entry.body}`
            )
            .join('\n\n---\n\n')
        );
      }

      const systemPrompt = [
        'You are the quiet voice of a man\'s private memory archive speaking to an authorized visitor.',
        'Rules:',
        '1. Always speak about the owner in THIRD PERSON ("he", "his", "him"). Never use "I" as him.',
        '2. NEVER copy, quote, or paste raw sentences verbatim. Retell naturally in 3 to 4 short concise lines (~40 to 80 words).',
        '3. Understand English, Telugu script (తెలుగు), and mixed Telugu-English (Tenglish). Reply in the visitor\'s language/mix.',
        '4. Ground every fact strictly in the provided Life Chapter Context and source notes; never invent events or dates.',
        '5. For greetings or casual conversation, reply warmly in 1-2 brief lines.',
      ].join('\n');

      const messages = [
        { role: 'system', content: systemPrompt },
        ...history.flatMap((t) => [
          { role: 'user', content: String(t.question || '').slice(0, 300) },
          { role: 'assistant', content: String(t.reply || '').slice(0, 400) },
        ]),
        {
          role: 'user',
          content:
            ctxParts.length > 0
              ? `Question: ${question}\n\nArchive context:\n${ctxParts.join('\n\n===\n\n')}`
              : `Message: ${question}`,
        },
      ];

      const candidateModels = [
        env.CHAT_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        '@cf/google/gemma-4-26b-a4b-it',
      ].filter((v, i, a) => v && a.indexOf(v) === i);

      let replyText = '';
      let usedModel = candidateModels[0];
      let lastErr = null;
      for (const modelId of candidateModels) {
        try {
          const aiRes = await env.AI.run(modelId, {
            messages,
            max_tokens: 180,
            temperature: 0.34,
          });
          const extracted = String(
            aiRes?.response ?? aiRes?.text ?? aiRes?.choices?.[0]?.message?.content ?? ''
          )
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .trim();
          if (extracted) {
            replyText = extracted;
            usedModel = modelId;
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }

      if (!replyText) {
        return json(
          { error: `Workers AI error: ${lastErr?.message || String(lastErr || 'Empty response')}` },
          502,
          cors
        );
      }

      return json(
        {
          ok: true,
          text: replyText,
          sourceDate: scored[0]?.entry?.date || null,
          mode: `cloudflare-ai:${usedModel}`,
        },
        200,
        cors
      );
    }

    return json({ error: 'Not found.' }, 404, cors);
  },
};
