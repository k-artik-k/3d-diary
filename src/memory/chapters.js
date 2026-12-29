// Life Chapter Cards — builds long-term compact third-person memory cards across ALL eras
// (childhood notebooks, school, college, arKive, Reddit) so big-picture questions work cleanly!

import { tokenizeForSearch } from './textExtractor.js';

function bucketEntriesByEra(entries) {
  const buckets = new Map();

  for (const e of entries) {
    let key = 'undated';
    let label = 'Undated Notes';
    if (e.era && e.era.trim()) {
      key = `era:${e.era.trim().toLowerCase()}`;
      label = e.era.trim().replace(/^\w/, (c) => c.toUpperCase());
    } else if (e.date && /^\d{4}/.test(e.date)) {
      const year = e.date.slice(0, 4);
      key = `year:${year}`;
      label = `Year ${year}`;
    } else if (e.source === 'reddit') {
      key = 'source:reddit';
      label = 'Reddit Reflections';
    }
    if (!buckets.has(key)) buckets.set(key, { key, label, entries: [] });
    buckets.get(key).entries.push(e);
  }

  return Array.from(buckets.values()).sort((a, b) => a.label.localeCompare(b.label));
}

function buildRecurringThreadsCard(entries) {
  const freq = new Map();
  for (const e of entries) {
    for (const t of new Set(e.tokens || [])) {
      if (t.length < 3) continue;
      freq.set(t, (freq.get(t) || 0) + 1);
    }
  }
  const topTerms = Array.from(freq.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([t]) => t);

  if (topTerms.length === 0) return null;
  return {
    id: 'chapter:recurring-threads',
    title: 'Recurring Themes & Threads',
    summary: `Across ${entries.length} entries, recurring threads include: ${topTerms.join(', ')}.`,
    tokens: topTerms,
    entryCount: entries.length,
    updatedAt: new Date().toISOString(),
  };
}

async function summarizeBucketWithOllama(bucket, status) {
  const sample = bucket.entries
    .slice(0, 8)
    .map((e) => `[${e.date || bucket.label}] ${e.title}: ${String(e.body || '').slice(0, 220)}`)
    .join('\n');

  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), 35000);
  try {
    const res = await fetch(`${status.base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: status.model,
        stream: false,
        keep_alive: '30m',
        options: { temperature: 0.25, num_predict: 110, num_ctx: 1536 },
        messages: [
          {
            role: 'system',
            content:
              'Summarize a cluster of personal diary excerpts into a compact third-person Life Chapter Card (2-3 plain sentences about "he", recurring places, people, habits, or moods). NEVER quote verbatim or invent facts.',
          },
          {
            role: 'user',
            content: `Chapter: ${bucket.label} (${bucket.entries.length} entries)\n\nExcerpts:\n${sample}`,
          },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const txt = String(data?.message?.content || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/\*\*/g, '')
      .trim();
    return txt || null;
  } catch {
    return null;
  } finally {
    clearTimeout(id);
  }
}

export async function generateChapterCards(entries, ollamaStatus, onProgress) {
  if (!entries || entries.length === 0) return [];

  const buckets = bucketEntriesByEra(entries);
  const chapters = [];
  const canUseLlm = Boolean(ollamaStatus?.online && ollamaStatus?.model && ollamaStatus?.base);

  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    onProgress?.(i + 1, buckets.length, b.label);

    let summary = null;
    if (canUseLlm) {
      summary = await summarizeBucketWithOllama(b, ollamaStatus);
    }

    if (!summary) {
      const titles = b.entries
        .map((e) => e.title)
        .filter((t) => t && t !== 'Untitled')
        .slice(0, 6);
      summary = titles.length
        ? `${b.entries.length} entries spanning ${b.label}, touching on: ${titles.join('; ')}.`
        : `${b.entries.length} personal entries kept from ${b.label}.`;
    }

    chapters.push({
      id: `chapter:${b.key}`,
      title: b.label,
      summary,
      tokens: Array.from(new Set(tokenizeForSearch(`${b.label} ${summary}`))),
      entryCount: b.entries.length,
      updatedAt: new Date().toISOString(),
    });
  }

  const threads = buildRecurringThreadsCard(entries);
  if (threads) chapters.push(threads);
  return chapters;
}
