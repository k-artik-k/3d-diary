// Optional local multilingual semantic embeddings via Ollama (bge-m3 / nomic-embed-text / mxbai-embed-large / all-minilm).
// Gracefully no-ops when no embedding model is pulled — never breaks keyword/date retrieval!

const PREFERRED_EMBED_MODELS = [
  'bge-m3',
  'nomic-embed-text',
  'mxbai-embed-large',
  'all-minilm',
];

export function pickEmbedModel(installed = []) {
  for (const pref of PREFERRED_EMBED_MODELS) {
    const hit = installed.find((m) => m === pref || m.startsWith(`${pref}:`) || m.includes(pref));
    if (hit) return hit;
  }
  return null;
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 1e-9 ? dot / denom : 0;
}

export async function embedText(text, status, timeoutMs = 12000) {
  const model = pickEmbedModel(status?.installed || []);
  if (!status?.online || !status?.base || !model) return null;

  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1400);
  if (!clean) return null;

  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // Modern Ollama /api/embed endpoint
    const res = await fetch(`${status.base}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, input: clean, keep_alive: '30m' }),
      signal: ctrl.signal,
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.embeddings?.[0])) {
        return { vector: data.embeddings[0], model };
      }
    }
    // Legacy Ollama /api/embeddings fallback
    const res2 = await fetch(`${status.base}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: clean, keep_alive: '30m' }),
      signal: ctrl.signal,
    });
    if (res2.ok) {
      const data2 = await res2.json();
      if (Array.isArray(data2?.embedding)) {
        return { vector: data2.embedding, model };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(id);
  }
}

export async function embedMissingEntries(entries, status, onProgress) {
  const model = pickEmbedModel(status?.installed || []);
  if (!model || !status?.online) return { updated: [], model: null };

  const missing = entries.filter((e) => !Array.isArray(e.vector) || e.vectorModel !== model);
  if (missing.length === 0) return { updated: [], model };

  const updated = [];
  for (let i = 0; i < missing.length; i++) {
    const e = missing[i];
    const blob = `${e.date || ''} ${e.era || ''} ${e.title || ''}\n${e.body || ''}`;
    const result = await embedText(blob, status);
    if (result?.vector) {
      updated.push({ ...e, vector: result.vector, vectorModel: result.model });
    }
    onProgress?.(i + 1, missing.length);
  }
  return { updated, model };
}
