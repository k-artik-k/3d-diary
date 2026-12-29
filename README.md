# 3D Interactive Diary

A quiet, candlelit **3D interactive memory diary** built with **Blender**, **Three.js**, and **local-only AI** (Ollama). Private entries stay strictly on your device in IndexedDB.

## What It Does

- **Realistic 3D desk scene (`1.57 MB` WebP GLB):** Aged cracked-leather diary with hinged cover and 5-cord spine, plain unruled rag parchment, melting beeswax candle with flickering flame and soft shadow falloff, faceted glass inkwell, cork stopper, and sculpted feather quill.
- **Physical ink physics (zero blur):** Your typed question sinks sharply down into the cotton paper fiber depth map; the diary's reply rises organically up out of the bare parchment while the quill rests still inside the inkwell.
- **Chronological cascading page flips:** Asking about a past date flips multiple curved parchment sheets proportional to the date gap, with layered paper foley and subtle camera shake.
- **Private multilingual recall (English, Telugu, Tenglish):**
  - Drag-and-drop (or open **Archive**) to bind an **arKive JSON v2 export**, **Reddit export** (`posts.csv`, `comments.csv`, or JSON), or an **AES-256-GCM encrypted `.palimp` backup**.
  - Locked (`passphrase_hash`) and time-locked arKive entries are skipped automatically.
  - Streams **third-person paraphrased answers** via local Ollama (`127.0.0.1:11434`, `qwen2.5:3b` by default) with follow-up memory and automatic offline fallback.
- **Ambient Web Audio foley:** Subtle room draft, candle crackle, leather creak, paper-flip snaps, and quill scratch ticks. No voiceover or cloud APIs.

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:5173/`, click the diary to open it, start typing, and press `Enter` to seal your ink.

### Optional Local AI (Ollama)

On Windows, run the included launcher to store models on `D:\Ollama\models` and unload automatically when idle:

```powershell
.\scripts\start-ai.ps1 qwen2.5:3b
```

*(For a smaller/faster CPU model, try `qwen2.5:1.5b`. For stronger Telugu grammar on systems with more RAM, try `qwen3:4b`.)*

## Privacy & Sharing Note

- Do **not** commit real diary exports or Reddit CSV/JSON files (`.gitignore` blocks them by default).
- When sharing publicly as a static site (e.g. GitHub Pages / Vercel / Cloudflare Pages), visitors without Ollama running locally fall back to the built-in browser retriever unless you add a separate server-side API or an in-browser WebGPU model.

## Project Structure

- `blender/` — Master Blender 5.3 source (`palimpsest_diary.blend`)
- `assets/` — Exported `palimpsest_scene.glb`, procedural PBR textures, and beauty renders
- `public/assets/` — Runtime WebP-packed GLB and parchment maps served by Vite
- `src/diary/` — Three.js scene, candle melt, cascading page flips, quill rig, ink shader, and page canvases
- `src/memory/` — IndexedDB store, arKive + Reddit parsers, AES-256-GCM encryption, date parser, multilingual RAG, and streaming Ollama client
- `src/audio/` — Procedural Web Audio foley engine
- `scripts/start-ai.ps1` — Optional on-demand Ollama launcher
