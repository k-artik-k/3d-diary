// Frontend client for the optional password-gated Cloudflare Worker backend.
// Stores ONLY the Worker URL and short-lived session token (sessionStorage — cleared when tab closes!).

const KEY_URL = 'diary-cloud-worker-url';
const KEY_TOKEN = 'diary-cloud-session-token';
const ENV_WORKER_URL = String(import.meta.env?.VITE_CLOUD_WORKER_URL || '').trim().replace(/\/+$/, '');

export function getDefaultCloudUrl() {
  return ENV_WORKER_URL;
}

export function isSitePasswordMode() {
  return Boolean(ENV_WORKER_URL);
}

export function getCloudUrl() {
  return localStorage.getItem(KEY_URL) || ENV_WORKER_URL || '';
}

export function setCloudUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (!clean) localStorage.removeItem(KEY_URL);
  else localStorage.setItem(KEY_URL, clean);
  return clean;
}

export function getCloudToken() {
  return sessionStorage.getItem(KEY_TOKEN) || '';
}

export function clearCloudSession() {
  sessionStorage.removeItem(KEY_TOKEN);
}

export async function unlockCloudWorker(workerUrl, password) {
  const base = setCloudUrl(workerUrl);
  if (!base) throw new Error('Enter your Cloudflare Worker URL first.');
  const res = await fetch(`${base}/api/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.token) {
    throw new Error(data?.error || 'Could not unlock.');
  }
  sessionStorage.setItem(KEY_TOKEN, data.token);
  return data;
}

export async function checkCloudStatus() {
  const base = getCloudUrl();
  const token = getCloudToken();
  if (!base || !token) return { unlocked: false, online: Boolean(base) };
  try {
    const res = await fetch(`${base}/api/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      if (res.status === 401) clearCloudSession();
      return { unlocked: false, online: true };
    }
    const data = await res.json();
    return { unlocked: true, online: true, ...data };
  } catch {
    return { unlocked: false, online: false };
  }
}

export async function uploadCuratedToCloud(entries, chapters) {
  const base = getCloudUrl();
  const token = getCloudToken();
  if (!base || !token) throw new Error('Unlock your Worker first.');
  const res = await fetch(`${base}/api/upload`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ entries, chapters }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Cloud upload failed.');
  return data;
}

export async function askCloudWorker({ question, history = [] }) {
  const base = getCloudUrl();
  const token = getCloudToken();
  if (!base || !token) return null;
  try {
    const res = await fetch(`${base}/api/ask`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ question, history }),
    });
    if (!res.ok) {
      if (res.status === 401) clearCloudSession();
      console.warn('Cloud Worker /api/ask failed:', res.status, await res.text().catch(() => ''));
      return null;
    }
    const data = await res.json();
    if (!data?.text) return null;
    return {
      text: data.text,
      sourceEntry: data.sourceDate ? { date: data.sourceDate } : null,
      mode: 'cloudflare-ai',
    };
  } catch {
    return null;
  }
}
