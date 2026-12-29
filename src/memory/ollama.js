// Local-only streaming Ollama connector (127.0.0.1).
// - Live NDJSON streaming so ink begins rising on the very first token (~1-2s)!
// - Third-person storytelling mode ("he did this... he went there...") — NEVER copies raw diary lines verbatim!
// - Multi-turn conversation history for natural follow-up questions.
// - Instant fallback to Memory Echo when Ollama is offline.

import { formatRagContext } from './retriever.js';

const PREFERRED_MODELS = [
  'qwen3:4b',
  'qwen2.5:3b',
  'qwen3:1.7b',
  'qwen2.5:1.5b',
  'gemma3:4b',
  'llama3.2:3b',
  'gemma3:1b',
];

function getEndpoints() {
  const isDevHttp = window.location.protocol.startsWith('http') && window.location.hostname === 'localhost';
  return isDevHttp ? ['/ollama', 'http://127.0.0.1:11434'] : ['http://127.0.0.1:11434'];
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 600) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(id);
  }
}

export async function warmupOllama(status) {
  if (!status?.online || !status?.model || !status?.base) return;
  try {
    await fetchWithTimeout(
      `${status.base}/api/generate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: status.model, prompt: '', keep_alive: '30m', options: { num_ctx: 1024 } }),
      },
      25000
    );
  } catch {
    // Non-blocking silent warmup
  }
}

export async function probeOllama() {
  for (const base of getEndpoints()) {
    try {
      const res = await fetchWithTimeout(`${base}/api/tags`, {}, 550);
      if (!res.ok) continue;
      const data = await res.json();
      const installed = (data.models || []).map((m) => String(m.name || m.model || '')).filter(Boolean);
      if (installed.length === 0) return { online: true, base, model: null, installed: [] };

      let picked = null;
      for (const pref of PREFERRED_MODELS) {
        const hit = installed.find((name) => name === pref || name.startsWith(pref));
        if (hit) {
          picked = hit;
          break;
        }
      }
      if (!picked) picked = installed[0];
      return { online: true, base, model: picked, installed };
    } catch {
      // Quietly try next endpoint
    }
  }
  return { online: false, base: null, model: null, installed: [] };
}

/**
 * Streams a natural third-person paraphrased answer from local Ollama.
 * Calls `onChunk(accumulatedCleanText)` as tokens arrive!
 */
export async function streamOllamaReply({
  question,
  matches = [],
  dateIntent = null,
  totalEntries = 0,
  history = [],
  status,
  onChunk,
}) {
  if (!status?.online || !status?.model || !status?.base) return null;

  const hasMatches = Array.isArray(matches) && matches.length > 0;
  const context = hasMatches ? formatRagContext(matches) : '';

  const systemPrompt = [
    'You are the quiet voice of a man\'s private memory book, speaking to whoever opened these pages.',
    'Strict rules:',
    '1. Always speak about the diary\'s owner in THIRD PERSON ("he", "his", "him") — e.g. "That evening, he went to...". Never pretend to be him with "I", and do not say "you did..." when recounting his life.',
    '2. NEVER copy, quote, or paste raw sentences from the diary notes word-for-word. Always summarize and retell what happened smoothly in your own concise words (3 to 4 short lines, ~40 to 75 words max).',
    '3. Understand English, Telugu script (తెలుగు), and mixed Telugu-English (Tenglish). Common Tenglish cues: roju=day, em chesadu/chesanu=what did he do, varsham=rain, ninna=yesterday, eroju=today, ela unnav=how are you, velladu/vellanu=went, kalisadu/kalisa=met, thinnadu/thinna=ate, taagadu/taaganu=drank, matladadu/matladanu=talked, gurthunda=do you remember.',
    '4. Reply in the same language or mix the visitor used. Plain natural prose — no bullet points, no quotes, no emojis, no markdown, no theatrical horror monologue.',
    '5. When source notes are provided, ground every fact strictly in them — never invent people, places, or dates.',
    '6. For greetings or casual conversation ("hello", "hi", "ela unnav"), answer warmly in 1 to 2 brief lines without complaining about missing diary entries.',
    '7. Only if asked about a specific date or past event with no matching notes, say honestly in 1 short line that nothing is kept from that day.',
  ].join('\n');

  let userPrompt;
  if (hasMatches) {
    userPrompt = [
      `Visitor asked: ${question}`,
      '',
      'Private notes for reference (recount naturally in third person, do NOT paste or quote verbatim):',
      context,
      '',
      'Write a fresh 3-4 line summary of what he did.',
    ].join('\n');
  } else if (dateIntent?.kind === 'exact') {
    userPrompt = `Visitor asked: "${question}"\nNo notes exist for ${dateIntent.label} (out of ${totalEntries} entries). Say honestly in 1 short line that nothing is kept from that day.`;
  } else {
    userPrompt = `Visitor wrote: ${question}`;
  }

  // Include last 3 turns for natural follow-up awareness
  const recentTurns = (history || []).slice(-3).flatMap((turn) => [
    { role: 'user', content: turn.question },
    { role: 'assistant', content: turn.reply },
  ]);

  const isQwen3 = status.model.toLowerCase().includes('qwen3');
  const payload = {
    model: status.model,
    stream: true,
    keep_alive: '30m',
    options: {
      temperature: 0.35,
      num_predict: 115,
      num_ctx: 1024,
    },
    messages: [
      { role: 'system', content: systemPrompt },
      ...recentTurns,
      { role: 'user', content: userPrompt },
    ],
  };
  if (isQwen3) payload.think = false;

  const ctrl = new AbortController();
  const timeoutId = setTimeout(() => ctrl.abort(), 50000);

  try {
    const res = await fetch(`${status.base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) return null;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let rawText = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const obj = JSON.parse(line);
          const token = obj?.message?.content || '';
          if (token) {
            rawText += token;
            const cleaned = rawText
              .replace(/<think>[\s\S]*?<\/think>/gi, '')
              .replace(/\*\*/g, '')
              .replace(/^[-*]\s+/gm, '')
              .replace(/^["“]|["”]$/g, '')
              .trimStart();
            onChunk?.(cleaned);
          }
        } catch {
          // Ignore partial NDJSON fragments
        }
      }
    }

    const finalClean = rawText
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/\*\*/g, '')
      .replace(/^[-*]\s+/gm, '')
      .replace(/^["“]|["”]$/g, '')
      .trim();

    if (!finalClean) return null;
    return {
      text: finalClean,
      sourceEntry: matches[0]?.entry || null,
      mode: `ollama:${status.model}`,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}
