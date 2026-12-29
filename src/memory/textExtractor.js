// Safe text extraction & Unicode-aware tokenizer for English, Telugu (\u0C00-\u0C7F), and Tenglish.
// Never uses innerHTML injection.

import { isStopword } from './stopwords.js';

export const TELUGU_CHAR_RE = /[\u0C00-\u0C7F]/;
const UNICODE_TOKEN_RE = /[\p{L}\p{M}\p{N}]+(?:['’.-][\p{L}\p{M}\p{N}]+)*/gu;
const EMOJI_RE = /[\p{Extended_Pictographic}\uFE0F\u200D]+/gu;

const HTML_ENTITY_MAP = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

const DOUBLE_VOWEL_WORDS = new Set([
  'cool', 'good', 'food', 'mood', 'moon', 'soon', 'room', 'book', 'look', 'took', 'school',
  'free', 'feel', 'sleep', 'deep', 'sweet', 'keep', 'meet', 'need', 'week', 'seen', 'been',
  'coffee', 'tree', 'green', 'street', 'too',
]);

function decodeEntities(str) {
  return str.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/gi, (m) => HTML_ENTITY_MAP[m.toLowerCase()] || ' ');
}

export function stripHtmlSafely(rawInput) {
  let s = String(rawInput || '');
  if (!s.trim()) return '';
  s = s
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<audio[\s\S]*?<\/audio>/gi, ' ')
    .replace(/<img[^>]*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?]]/g, (_, target, alias) => alias || target)
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*_`~#>]+/g, ' ')
    .replace(EMOJI_RE, ' ');
  return s
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export function collapseStretchedLetters(word) {
  if (!word || TELUGU_CHAR_RE.test(word)) return word;
  if (!/([a-zA-Z])\1{2,}/.test(word)) return word;
  const single = word.replace(/([a-zA-Z])\1{2,}/g, '$1');
  const doubleVowel = word
    .replace(/([aeiouAEIOU])\1{2,}/g, '$1$1')
    .replace(/([^aeiouAEIOU])\1{2,}/g, '$1');
  return DOUBLE_VOWEL_WORDS.has(doubleVowel.toLowerCase()) ? doubleVowel : single;
}

export function stemSimpleKey(norm) {
  if (!norm) return '';
  if (TELUGU_CHAR_RE.test(norm)) {
    if (norm.length >= 5) {
      return norm.replace(/(?:ానికి|ాల్లో|ాలోకి|ులో|ుకి|ుకు|లో|తో|కి|కు|ని)$/, '');
    }
    return norm;
  }
  if (norm.length <= 4) return norm;
  if (norm.endsWith('ies') && norm.length > 5) return `${norm.slice(0, -3)}y`;
  if (norm.endsWith('ing') && norm.length > 5) return norm.slice(0, -3);
  if (norm.endsWith('ed') && norm.length > 4) return norm.slice(0, -2);
  if (norm.endsWith('s') && !norm.endsWith('ss')) return norm.slice(0, -1);
  return norm;
}

export function tokenizeForSearch(text) {
  const matches = String(text || '').match(UNICODE_TOKEN_RE) || [];
  const out = [];
  for (const raw of matches) {
    const hasTelugu = TELUGU_CHAR_RE.test(raw);
    const cleaned = hasTelugu
      ? raw.replace(/^['’.-]+|['’.-]+$/g, '')
      : collapseStretchedLetters(raw.replace(/^['’.-]+|['’.-]+$/g, ''));
    if (!cleaned) continue;
    const norm = hasTelugu ? cleaned : cleaned.replace(/['’]s$/i, '').toLowerCase();
    if (!norm || norm.length < (hasTelugu ? 2 : 2)) continue;
    if (/^\d+$/.test(norm)) continue;
    if (isStopword(norm)) continue;
    out.push(stemSimpleKey(norm));
  }
  return out;
}

export function splitSentences(text) {
  return String(text || '')
    .split(/(?:\n+|(?<=[.?!।])\s+)/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 6 && /[\p{L}\p{N}]/u.test(s));
}

export function detectQueryLanguage(query) {
  const hasTe = TELUGU_CHAR_RE.test(query);
  const hasLat = /[a-zA-Z]/.test(query);
  if (hasTe && hasLat) return 'mixed';
  if (hasTe) return 'telugu';
  return 'latin';
}
