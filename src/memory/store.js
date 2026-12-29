// Local-only IndexedDB storage (v2) supporting:
// - arKive JSON v2 exports (skips drafts, passphrase_hash, future unlock_at / is_time_locked)
// - Reddit official data exports (posts.csv, comments.csv, or JSON arrays)
// - Plain .txt / .md multi-era diary notebooks (childhood, school, college, scanned OCR text)
// - Persistent Life Chapter Cards & optional cached multilingual semantic vectors!

import { parseDateIntent } from './dateParser.js';
import { stripHtmlSafely, tokenizeForSearch } from './textExtractor.js';

const DB_NAME = 'palimpsest-archive';
const DB_VERSION = 2;
const STORE_ENTRIES = 'entries';
const STORE_META = 'meta';
const STORE_CHAPTERS = 'chapters';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        db.createObjectStore(STORE_ENTRIES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_CHAPTERS)) {
        db.createObjectStore(STORE_CHAPTERS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    return obj;
  });
}

function makeNormalizedEntry({ id, date, title, subtitle = '', body, space = '', tags = [], source = 'arkive', era = '' }) {
  const cleanTitle = stripHtmlSafely(title || '');
  const cleanSubtitle = stripHtmlSafely(subtitle || '');
  const cleanBody = stripHtmlSafely(body || '');
  if (!cleanTitle && !cleanBody) return null;
  const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
  const searchBlob = `${era}\n${cleanTitle}\n${cleanSubtitle}\n${space}\n${tags.join(' ')}\n${cleanBody}`;
  return {
    id,
    date: isoDate,
    title: cleanTitle || 'Untitled',
    subtitle: cleanSubtitle,
    body: cleanBody,
    space,
    tags,
    source,
    era,
    tokens: Array.from(new Set(tokenizeForSearch(searchBlob))),
  };
}

export function parseArkiveExport(rawJson) {
  const data = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
  const posts = Array.isArray(data?.posts) ? data.posts : null;
  if (!posts) {
    throw new Error('Not a valid arKive JSON export (missing "posts" array).');
  }

  const spaceMap = new Map(
    (Array.isArray(data.spaces) ? data.spaces : []).map((s) => [String(s.id), String(s.name || '')])
  );
  const tagMap = new Map(
    (Array.isArray(data.tags) ? data.tags : []).map((t) => [String(t.id), String(t.name || '')])
  );
  const tagsByPost = new Map();
  for (const pt of Array.isArray(data.post_tags) ? data.post_tags : []) {
    const postId = String(pt.post_id);
    const tagName = tagMap.get(String(pt.tag_id));
    if (!tagName) continue;
    if (!tagsByPost.has(postId)) tagsByPost.set(postId, []);
    tagsByPost.get(postId).push(tagName);
  }

  const nowIso = new Date().toISOString();
  const entries = [];
  let skippedLocked = 0;
  let skippedDrafts = 0;

  for (const p of posts) {
    if (p.is_draft) {
      skippedDrafts += 1;
      continue;
    }
    const isTimeLocked = Boolean(p.is_time_locked) || Boolean(p.unlock_at && String(p.unlock_at) > nowIso);
    if (p.passphrase_hash || isTimeLocked) {
      skippedLocked += 1;
      continue;
    }

    const rawId = String(p.id ?? entries.length);
    const entry = makeNormalizedEntry({
      id: `arkive:${rawId}`,
      date: String(p.date_tag || p.published_at || p.created_at || '').slice(0, 10),
      title: p.title || '',
      subtitle: p.subtitle || '',
      body: p.body || '',
      space: p.space_id ? spaceMap.get(String(p.space_id)) || '' : '',
      tags: tagsByPost.get(rawId) || [],
      source: 'arkive',
      era: p.space_id ? spaceMap.get(String(p.space_id)) || '' : '',
    });
    if (entry) entries.push(entry);
  }

  entries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return {
    entries,
    meta: {
      key: 'summary',
      count: entries.length,
      skippedLocked,
      skippedDrafts,
      importedAt: nowIso,
      exportedAt: data.exported_at || null,
    },
  };
}

export function parseRedditExport(rawText, filename = 'reddit.csv') {
  const entries = [];
  let records = [];

  if (filename.toLowerCase().endsWith('.json') || rawText.trim().startsWith('[') || rawText.trim().startsWith('{')) {
    const parsed = JSON.parse(rawText);
    if (Array.isArray(parsed)) records = parsed;
    else if (Array.isArray(parsed?.data?.children)) records = parsed.data.children.map((c) => c.data || {});
    else if (Array.isArray(parsed?.posts)) records = parsed.posts;
    else if (Array.isArray(parsed?.comments)) records = parsed.comments;
  } else {
    records = parseCsvRows(rawText);
  }

  records.forEach((r, idx) => {
    const rawDate = r.date || r.created_at || (r.created_utc ? new Date(Number(r.created_utc) * 1000).toISOString() : '');
    const date = String(rawDate).slice(0, 10);
    const body = r.body || r.selftext || r.text || '';
    const title = r.title || (r.subreddit ? `r/${r.subreddit}` : '');
    if (!body && !title) return;
    if (body === '[deleted]' || body === '[removed]') return;
    const entry = makeNormalizedEntry({
      id: `reddit:${r.id || idx}-${date}`,
      date,
      title,
      body,
      space: r.subreddit ? `r/${r.subreddit}` : 'Reddit',
      tags: r.subreddit ? [String(r.subreddit)] : [],
      source: 'reddit',
      era: 'reddit',
    });
    if (entry) entries.push(entry);
  });

  if (entries.length === 0) {
    throw new Error('No usable Reddit posts or comments found in that file.');
  }
  entries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return { entries, addedCount: entries.length };
}

/**
 * Parses plain .txt / .md childhood diaries, OCR notebook dumps, or multi-entry notes.
 * Auto-detects date headers (e.g. "2015-06-14", "14th June 2015", "# ..."), else splits cleanly by paragraphs.
 */
export function parsePlainTextNotebook(rawText, filename = 'notebook.txt', eraLabel = 'childhood') {
  const baseName = filename.replace(/\.(txt|md|markdown)$/i, '').replace(/[_-]+/g, ' ').trim();
  const normalized = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) throw new Error('That text file is empty.');

  const lines = normalized.split('\n');
  const sections = [];
  let cur = { date: '', title: baseName || 'Notebook', lines: [] };

  const headerDateMatch = (line) => {
    const clean = line.replace(/^#+\s*/, '').trim();
    if (clean.length > 52) return null;
    const intent = parseDateIntent(clean);
    if (intent?.kind === 'exact') return { date: intent.date, title: clean };
    if (/^#{1,3}\s+/.test(line)) return { date: '', title: clean };
    return null;
  };

  for (const line of lines) {
    const hit = headerDateMatch(line);
    if (hit && cur.lines.join('').trim().length > 0) {
      sections.push(cur);
      cur = { date: hit.date, title: hit.title, lines: [] };
      continue;
    }
    if (hit && !cur.date) {
      cur.date = hit.date;
      cur.title = hit.title;
      continue;
    }
    cur.lines.push(line);
  }
  if (cur.lines.join('').trim().length > 0) sections.push(cur);

  // If no explicit headers split a huge file, chunk cleanly into ~550-char paragraph slices
  const finalEntries = [];
  const fileDateIntent = parseDateIntent(baseName);
  const fallbackDate = fileDateIntent?.kind === 'exact' ? fileDateIntent.date : '';

  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const sec = sections[sIdx];
    const body = sec.lines.join('\n').trim();
    if (body.length <= 900) {
      const e = makeNormalizedEntry({
        id: `notebook:${baseName}:${sIdx}`,
        date: sec.date || fallbackDate,
        title: sec.title,
        body,
        space: eraLabel,
        tags: [eraLabel],
        source: 'notebook',
        era: eraLabel,
      });
      if (e) finalEntries.push(e);
    } else {
      const paras = body.split(/\n{2,}/);
      let chunk = '';
      let cIdx = 0;
      for (const p of paras) {
        if ((chunk + '\n\n' + p).length > 680 && chunk.trim()) {
          const e = makeNormalizedEntry({
            id: `notebook:${baseName}:${sIdx}-${cIdx++}`,
            date: sec.date || fallbackDate,
            title: `${sec.title} (${cIdx})`,
            body: chunk.trim(),
            space: eraLabel,
            tags: [eraLabel],
            source: 'notebook',
            era: eraLabel,
          });
          if (e) finalEntries.push(e);
          chunk = p;
        } else {
          chunk = chunk ? `${chunk}\n\n${p}` : p;
        }
      }
      if (chunk.trim()) {
        const e = makeNormalizedEntry({
          id: `notebook:${baseName}:${sIdx}-${cIdx++}`,
          date: sec.date || fallbackDate,
          title: cIdx > 1 ? `${sec.title} (${cIdx})` : sec.title,
          body: chunk.trim(),
          space: eraLabel,
          tags: [eraLabel],
          source: 'notebook',
          era: eraLabel,
        });
        if (e) finalEntries.push(e);
      }
    }
  }

  return { entries: finalEntries, addedCount: finalEntries.length };
}

export async function mergeArchiveEntries(newEntries, metaPatch = {}) {
  const existing = await loadArchive().catch(() => ({ entries: [], meta: null, chapters: [] }));
  const map = new Map();
  for (const e of existing.entries || []) map.set(e.id, e);
  for (const e of newEntries) {
    const prev = map.get(e.id);
    // Preserve cached semantic vector if text did not change!
    if (prev?.vector && !e.vector && prev.body === e.body) {
      map.set(e.id, { ...e, vector: prev.vector, vectorModel: prev.vectorModel });
    } else {
      map.set(e.id, e);
    }
  }

  const merged = Array.from(map.values()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const arkiveCount = merged.filter((e) => e.source === 'arkive' || !e.source).length;
  const redditCount = merged.filter((e) => e.source === 'reddit').length;
  const notebookCount = merged.filter((e) => e.source === 'notebook').length;
  const vectorCount = merged.filter((e) => Array.isArray(e.vector)).length;
  const summary = {
    key: 'summary',
    count: merged.length,
    arkiveCount,
    redditCount,
    notebookCount,
    vectorCount,
    skippedLocked: metaPatch.skippedLocked ?? existing.meta?.skippedLocked ?? 0,
    skippedDrafts: metaPatch.skippedDrafts ?? existing.meta?.skippedDrafts ?? 0,
    importedAt: new Date().toISOString(),
  };

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ENTRIES, STORE_META], 'readwrite');
    const es = tx.objectStore(STORE_ENTRIES);
    const ms = tx.objectStore(STORE_META);
    es.clear();
    for (const entry of merged) es.put(entry);
    ms.put(summary);
    tx.oncomplete = () => {
      db.close();
      resolve({ entries: merged, meta: summary, chapters: existing.chapters || [] });
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function saveChapters(chapters) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_CHAPTERS], 'readwrite');
    const store = tx.objectStore(STORE_CHAPTERS);
    store.clear();
    for (const ch of chapters) store.put(ch);
    tx.oncomplete = () => {
      db.close();
      resolve(chapters);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function saveArchive(parsed) {
  return mergeArchiveEntries(parsed.entries, parsed.meta);
}

export async function loadArchive() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ENTRIES, STORE_META, STORE_CHAPTERS], 'readonly');
    const entriesReq = tx.objectStore(STORE_ENTRIES).getAll();
    const metaReq = tx.objectStore(STORE_META).get('summary');
    const chReq = tx.objectStore(STORE_CHAPTERS).getAll();
    tx.oncomplete = () => {
      const entries = (entriesReq.result || []).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      db.close();
      resolve({
        entries,
        meta: metaReq.result || null,
        chapters: chReq.result || [],
      });
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function clearArchive() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ENTRIES, STORE_META, STORE_CHAPTERS], 'readwrite');
    tx.objectStore(STORE_ENTRIES).clear();
    tx.objectStore(STORE_META).clear();
    tx.objectStore(STORE_CHAPTERS).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
