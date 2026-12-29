// Multilingual local RAG retriever + third-person paraphrasing fallback + "On This Day" anniversary lookup.
// Supports English, Telugu script (\u0C00-\u0C7F), and mixed Telugu + English (Tenglish).

import { formatHumanDate, parseDateIntent } from './dateParser.js';
import { splitSentences, tokenizeForSearch } from './textExtractor.js';

function scoreEntry(entry, queryTokens, dateIntent, idfMap) {
  let score = 0;
  let exactDateMatch = false;

  if (dateIntent) {
    if (dateIntent.kind === 'exact' && entry.date === dateIntent.date) {
      score += 40;
      exactDateMatch = true;
    } else if (dateIntent.kind === 'month' && entry.date.startsWith(dateIntent.month)) {
      score += 18;
    } else if (dateIntent.kind === 'year' && entry.date.startsWith(dateIntent.year)) {
      score += 10;
    }
  }

  if (queryTokens.length > 0) {
    const entrySet = new Set(entry.tokens || []);
    const titleLower = `${entry.title} ${entry.subtitle} ${(entry.tags || []).join(' ')} ${entry.space}`.toLowerCase();
    for (const qt of queryTokens) {
      const idf = idfMap.get(qt) || 1.2;
      if (entrySet.has(qt)) {
        score += 2.2 * idf;
        if (titleLower.includes(qt)) score += 1.4 * idf;
      } else {
        for (const et of entrySet) {
          if (qt.length >= 4 && et.length >= 4 && (et.startsWith(qt.slice(0, 4)) || qt.startsWith(et.slice(0, 4)))) {
            score += 0.75 * idf;
            break;
          }
        }
      }
    }
  }

  return { entry, score, exactDateMatch };
}

export function retrieveEntries(query, entries, limit = 4) {
  if (!entries || entries.length === 0) {
    return { matches: [], dateIntent: null, queryTokens: [] };
  }

  const allDates = entries.map((e) => e.date).filter(Boolean);
  const dateIntent = parseDateIntent(query, allDates);
  const queryTokens = Array.from(new Set(tokenizeForSearch(query)));

  const dfMap = new Map();
  for (const e of entries) {
    const seen = new Set(e.tokens || []);
    for (const t of seen) dfMap.set(t, (dfMap.get(t) || 0) + 1);
  }
  const N = entries.length;
  const idfMap = new Map();
  for (const [t, df] of dfMap.entries()) {
    idfMap.set(t, Math.log((N + 1) / (df + 0.5)) + 0.6);
  }

  const scored = entries
    .map((e) => scoreEntry(e, queryTokens, dateIntent, idfMap))
    .filter((r) => r.score > 0.6)
    .sort((a, b) => {
      if (a.exactDateMatch !== b.exactDateMatch) return a.exactDateMatch ? -1 : 1;
      if (Math.abs(b.score - a.score) > 0.25) return b.score - a.score;
      return (b.entry.date || '').localeCompare(a.entry.date || '');
    });

  if (dateIntent?.kind === 'exact') {
    const exactOnly = scored.filter((r) => r.exactDateMatch);
    if (exactOnly.length > 0) return { matches: exactOnly.slice(0, limit), dateIntent, queryTokens };
    return { matches: [], dateIntent, queryTokens };
  }

  return { matches: scored.slice(0, limit), dateIntent, queryTokens };
}

/**
 * Silent anniversary lookup: finds an entry on today's month-day from an earlier year/month.
 */
export function findOnThisDayEntry(entries, now = new Date()) {
  if (!entries || entries.length === 0) return null;
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const mmdd = todayIso.slice(5, 10);
  const dd = todayIso.slice(8, 10);

  // First preference: same MM-DD from a previous year
  const sameYearDay = entries.find((e) => e.date && e.date !== todayIso && e.date.slice(5, 10) === mmdd);
  if (sameYearDay) return sameYearDay;

  // Gentle fallback: same day of month from an earlier month
  const sameMonthDay = entries.find((e) => e.date && e.date < todayIso && e.date.slice(8, 10) === dd);
  return sameMonthDay || null;
}

// Lightweight first->third person converter for offline fallback so it recounts rather than dumps verbatim
function shiftToThirdPerson(sentence) {
  return String(sentence || '')
    .replace(/\bI\s+am\b/gi, 'he was')
    .replace(/\bI['’]m\b/gi, 'he was')
    .replace(/\bI['’]ve\b/gi, 'he had')
    .replace(/\bI\s+was\b/gi, 'he was')
    .replace(/\bI\b/g, 'he')
    .replace(/\bmy\b/gi, 'his')
    .replace(/\bmine\b/gi, 'his')
    .replace(/\bme\b/gi, 'him')
    .replace(/\bmyself\b/gi, 'himself')
    .replace(/^(Went|Had|Got|Met|Talked|Ate|Slept|Watched|Read|Wrote|Walked|Sat|Stayed|Visited|Played|Finished|Started)\b/, (m) => `He ${m.toLowerCase()}`)
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildMemoryEchoReply(query, retrieval, totalEntries) {
  if (totalEntries === 0) {
    return {
      text: 'Nothing has been bound here yet, and the local voice is resting offline.',
      sourceEntry: null,
      mode: 'empty',
    };
  }

  const { matches, dateIntent } = retrieval;
  if (!matches || matches.length === 0) {
    if (dateIntent?.kind === 'exact') {
      return {
        text: `Nothing is kept from ${dateIntent.label}.`,
        sourceEntry: null,
        mode: 'echo-miss',
      };
    }
    return {
      text: 'Nothing among these pages seems to hold that.',
      sourceEntry: null,
      mode: 'echo-miss',
    };
  }

  const top = matches[0].entry;
  const dateLabel = formatHumanDate(top.date);
  const rawSentences = splitSentences(top.body);

  const qSet = new Set(retrieval.queryTokens || []);
  const scored = rawSentences.map((sent, idx) => {
    let overlap = 0;
    for (const st of tokenizeForSearch(sent)) if (qSet.has(st)) overlap += 2;
    if (idx === 0) overlap += 0.6;
    if (sent.length >= 24 && sent.length <= 130) overlap += 0.4;
    return { sent, idx, score: overlap };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const picked = scored
    .slice(0, 2)
    .sort((a, b) => a.idx - b.idx)
    .map((x) => shiftToThirdPerson(x.sent));

  const summary = picked.length > 0
    ? `On ${dateLabel}, ${picked.join(' ').replace(/^He /, 'he ')}`
    : `On ${dateLabel}, he left a brief note about ${top.title.toLowerCase()}.`;

  return {
    text: summary.slice(0, 320),
    sourceEntry: top,
    mode: 'echo',
  };
}

export function formatRagContext(matches) {
  return matches
    .slice(0, 3)
    .map((m, i) => {
      const e = m.entry;
      const bodySnippet = e.body.length > 900 ? `${e.body.slice(0, 900)}…` : e.body;
      return [
        `[Source ${i + 1} · ${e.source || 'diary'}] Date: ${e.date || 'unknown'} (${formatHumanDate(e.date)})`,
        e.title ? `Topic: ${e.title}` : '',
        e.space ? `Context: ${e.space}` : '',
        `Raw notes (DO NOT copy verbatim — paraphrase in third person): ${bodySnippet}`,
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n---\n\n');
}
