// Natural date parser for English, Telugu script, and Tenglish diary queries.
// Handles "28th september 2026", "sep 28 2026", "28/09/2026", "yesterday", "last december", "సెప్టెంబర్ 28", etc.

const MONTHS = {
  jan: 1, january: 1, 'జనవరి': 1,
  feb: 2, february: 2, 'ఫిబ్రవరి': 2,
  mar: 3, march: 3, 'మార్చి': 3,
  apr: 4, april: 4, 'ఏప్రిల్': 4,
  may: 5, 'మే': 5,
  jun: 6, june: 6, 'జూన్': 6,
  jul: 7, july: 7, 'జులై': 7, 'జూలై': 7,
  aug: 8, august: 8, 'ఆగస్టు': 8, 'ఆగస్ట్': 8,
  sep: 9, sept: 9, september: 9, 'సెప్టెంబర్': 9, 'సెప్టెంబరు': 9,
  oct: 10, october: 10, 'అక్టోబర్': 10, 'అక్టోబరు': 10,
  nov: 11, november: 11, 'నవంబర్': 11, 'నవంబరు': 11,
  dec: 12, december: 12, 'డిసెంబర్': 12, 'డిసెంబరు': 12,
};

const MONTH_NAMES_ALT = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toIsoDate(y, m, d) {
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function formatOffsetDays(daysOffset, now = new Date()) {
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysOffset);
  return toIsoDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
}

export function formatHumanDate(isoDate) {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate || 'Undated';
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dt.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function parseDateIntent(query, referenceDates = [], now = new Date()) {
  const q = String(query || '').toLowerCase().trim();
  if (!q) return null;

  const currentYear = now.getFullYear();

  // Relative phrases (English + Telugu + Tenglish)
  if (/\b(?:today|eroju|eeroju)\b|ఈరోజు|ఈ రోజు/.test(q)) {
    const iso = formatOffsetDays(0, now);
    return { kind: 'exact', date: iso, label: formatHumanDate(iso) };
  }
  if (/\b(?:day before yesterday|monna)\b|మొన్న/.test(q)) {
    const iso = formatOffsetDays(-2, now);
    return { kind: 'exact', date: iso, label: formatHumanDate(iso) };
  }
  if (/\b(?:yesterday|ninna)\b|నిన్న/.test(q)) {
    const iso = formatOffsetDays(-1, now);
    return { kind: 'exact', date: iso, label: formatHumanDate(iso) };
  }

  // ISO date: 2026-09-28
  let m = q.match(/\b((?:19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) {
    const iso = toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
    if (iso) return { kind: 'exact', date: iso, label: formatHumanDate(iso) };
  }

  // DMY numeric: 28/09/2026 or 28-9-2026
  m = q.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:19|20)\d{2})\b/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    const d = b > 12 ? b : a;
    const mo = b > 12 ? a : b;
    const iso = toIsoDate(y, mo, d);
    if (iso) return { kind: 'exact', date: iso, label: formatHumanDate(iso) };
  }

  // "28th september 2026" or "28 sep" or "28 సెప్టెంబర్ 2026"
  const dmRe = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_NAMES_ALT})(?:,?\\s+((?:19|20)\\d{2}))?`, 'iu');
  m = q.match(dmRe);
  if (m) {
    const d = Number(m[1]);
    const mo = MONTHS[m[2].toLowerCase()];
    let y = m[3] ? Number(m[3]) : null;
    if (!y) {
      // Pick closest matching year in archive if available, else current year
      const suffix = `-${pad2(mo)}-${pad2(d)}`;
      const hits = referenceDates.filter((rd) => rd.endsWith(suffix)).sort().reverse();
      y = hits.length ? Number(hits[0].slice(0, 4)) : currentYear;
    }
    const iso = toIsoDate(y, mo, d);
    if (iso) return { kind: 'exact', date: iso, label: formatHumanDate(iso) };
  }

  // "september 28th, 2026" or "sep 28" or "సెప్టెంబర్ 28"
  const mdRe = new RegExp(`(${MONTH_NAMES_ALT})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+((?:19|20)\\d{2}))?`, 'iu');
  m = q.match(mdRe);
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()];
    const d = Number(m[2]);
    let y = m[3] ? Number(m[3]) : null;
    if (!y) {
      const suffix = `-${pad2(mo)}-${pad2(d)}`;
      const hits = referenceDates.filter((rd) => rd.endsWith(suffix)).sort().reverse();
      y = hits.length ? Number(hits[0].slice(0, 4)) : currentYear;
    }
    const iso = toIsoDate(y, mo, d);
    if (iso) return { kind: 'exact', date: iso, label: formatHumanDate(iso) };
  }

  // Month (+ optional year / "last"): "last december", "may 2026", "september"
  const monthOnlyRe = new RegExp(`(?:(last)\\s+)?(${MONTH_NAMES_ALT})(?:\\s+((?:19|20)\\d{2}))?`, 'iu');
  m = q.match(monthOnlyRe);
  if (m) {
    const isLast = Boolean(m[1]);
    const mo = MONTHS[m[2].toLowerCase()];
    let y = m[3] ? Number(m[3]) : null;
    if (!y) {
      if (isLast && mo > now.getMonth() + 1) y = currentYear - 1;
      else y = currentYear;
      const prefix = `${y}-${pad2(mo)}-`;
      if (!m[3] && !isLast && !referenceDates.some((rd) => rd.startsWith(prefix))) {
        const hits = referenceDates.filter((rd) => rd.slice(5, 7) === pad2(mo)).sort().reverse();
        if (hits.length) y = Number(hits[0].slice(0, 4));
      }
    }
    const ym = `${y}-${pad2(mo)}`;
    return { kind: 'month', month: ym, label: ym };
  }

  // Standalone year: "in 2026"
  m = q.match(/\b((?:19|20)\d{2})\b/);
  if (m) {
    return { kind: 'year', year: m[1], label: m[1] };
  }

  return null;
}
