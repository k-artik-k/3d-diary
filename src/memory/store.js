// Local-only IndexedDB storage supporting:
// - arKive JSON v2 exports (skipping drafts, passphrase_hash, and future unlock_at/is_time_locked entries)
// - Reddit official data exports (posts.csv, comments.csv, or JSON post/comment arrays)
// - Optional AES-256-GCM encrypted backup files (.palimp)

import { stripHtmlSafely, tokenizeForSearch } from './textExtractor.js';

const DB_NAME = 'palimpsest-archive';
const DB_VERSION = 1;
const STORE_ENTRIES = 'entries';
const STORE_META = 'meta';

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

function makeNormalizedEntry({ id, date, title, subtitle = '', body, space = '', tags = [], source = 'arkive' }) {
  const cleanTitle = stripHtmlSafely(title || '');
  const cleanSubtitle = stripHtmlSafely(subtitle || '');
  const cleanBody = stripHtmlSafely(body || '');
  if (!cleanTitle && !cleanBody) return null;
  const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '';
  const searchBlob = `${cleanTitle}\n${cleanSubtitle}\n${space}\n${tags.join(' ')}\n${cleanBody}`;
  return {
    id,
    date: isoDate,
    title: cleanTitle || 'Untitled',
    subtitle: cleanSubtitle,
    body: cleanBody,
    space,
    tags,
    source,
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
    });
    if (entry) entries.push(entry);
  });

  if (entries.length === 0) {
    throw new Error('No usable Reddit posts or comments found in that file.');
  }
  entries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return { entries, addedCount: entries.length };
}

export async function mergeArchiveEntries(newEntries, metaPatch = {}) {
  const existing = await loadArchive().catch(() => ({ entries: [], meta: null }));
  const map = new Map();
  for (const e of existing.entries || []) map.set(e.id, e);
  for (const e of newEntries) map.set(e.id, e);

  const merged = Array.from(map.values()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const arkiveCount = merged.filter((e) => e.source !== 'reddit').length;
  const redditCount = merged.filter((e) => e.source === 'reddit').length;
  const summary = {
    key: 'summary',
    count: merged.length,
    arkiveCount,
    redditCount,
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
      resolve({ entries: merged, meta: summary });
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
    const tx = db.transaction([STORE_ENTRIES, STORE_META], 'readonly');
    const entriesReq = tx.objectStore(STORE_ENTRIES).getAll();
    const metaReq = tx.objectStore(STORE_META).get('summary');
    tx.oncomplete = () => {
      const entries = (entriesReq.result || []).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      db.close();
      resolve({ entries, meta: metaReq.result || null });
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
    const tx = db.transaction([STORE_ENTRIES, STORE_META], 'readwrite');
    tx.objectStore(STORE_ENTRIES).clear();
    tx.objectStore(STORE_META).clear();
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
