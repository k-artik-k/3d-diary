# Password-Gated Cloudflare Worker (Optional Shareable Link)

This Worker lets you share your 3D diary as a working online link **strictly behind a password**.

- Every protected route (`/api/status`, `/api/upload`, `/api/ask`) rejects requests with `401` unless the caller holds a valid HMAC-signed 12-hour token issued by `/api/unlock`.
- Password checks are constant-time and rate-limited (`6` wrong guesses per IP per `15 min`).
- Uses `@cf/baai/bge-m3` (multilingual English/Telugu/Tenglish embeddings) and `@cf/meta/llama-3.1-8b-instruct`.

> **Privacy reminder:** Only upload curated memories you are comfortable storing on Cloudflare KV and processing via Workers AI. Keep intimate or locked entries strictly local in the browser + Ollama.

## Deploy (3 Minutes)

```powershell
cd worker
npx wrangler login
npx wrangler kv namespace create DIARY_KV
# Paste the returned namespace id into worker/wrangler.toml

npx wrangler secret put DIARY_PASSWORD
npx wrangler secret put SESSION_SECRET   # any long random string

npx wrangler deploy
```

Then in your diary site:
1. Open **Archive** → paste your deployed Worker URL → click **Unlock Cloud** → enter `DIARY_PASSWORD`.
2. Click **Sync Curated to Cloud** to upload and embed only the entries you bound inside this browser.
3. Share the frontend URL + password with whoever you trust — visitors enter the password once inside the diary to unlock live AI replies.
