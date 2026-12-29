# Standalone 3D Interactive Diary — Project Context

> **Status:** Name, typography, and Blender 3D scene pass complete (`palimpsest_scene.glb` exported). Web runtime not built yet.  
> **Project Title:** **Palimpsest** (rename folder `3D-Diary` → `Palimpsest` whenever ready).

---

## 1. Core Concept

A realistic, dark, horror-leaning **3D interactive diary website** inspired by the *feel* of a haunted enchanted ledger — **strictly question-and-answer / memory reflection** (no ghosts, no jump scares, no video clips, no horror gore, no spoken voiceover).

- **Viewport:** Strictly fit-screen (`100vw × 100dvh`, `overflow: hidden`). **Zero scrollbars.**
- **Setting:** A closed, pitch-dark room where only the **worn dark-oak table**, **black leather-bound diary**, **one flickering beeswax candle in a tarnished brass holder**, and **glass inkwell + feather quill** are visible. Everything else fades deep into darkness.
- **Audio:** **No speaking / narration / voiceover audio.** Text only. Optional subtle diegetic sound effects (room tone draft, leather creak on open/close, paper rustle on page turn, soft quill-scratch ticks while typing and when the reply appears).
- **Privacy & Ownership:** Completely local-first. Takes diary inputs from **arKive** (`d:\KARTIK\Projs\Pvt-Diary`). Never sends private diary content to third-party cloud AI APIs.

---

## 2. Final Project Name

**Palimpsest** — real historical term for parchment whose earlier writing fades or is scraped away before new writing appears. Matches the ink-fade-and-memory-reply mechanic directly and pairs cleanly with **arKive**.

*(Rejected earlier: Tom Riddle's Diary, The Ink Clincher, The Inked Ledger.)*

---

## 3. Tech Stack & 3D Asset Pipeline

- **3D Authoring:** **Blender** (connected via Blender MCP server in this environment) to model and bake realistic PBR assets, exported as optimized `.glb` / `.gltf` files:
  - Dark worn oak desk (deep wood grain, scratches, beveled edge).
  - Black leather diary (embossed spine ridges, slightly curled cover corners, tarnished brass corner guards, stitched binding, cloth ribbon bookmark, separate hinged cover + page stack meshes + arched left/right writing page meshes).
  - Tarnished brass candle holder + melting tallow/beeswax candle + wax drips.
  - Faceted glass inkwell (subtle refractive glass / dark ink volume inside) + sculpted feather quill.
  - Minimal closed-room backdrop (dark plaster/stone walls catching only faint candle falloff).
- **Web Runtime:** **Vite + Three.js** (or React Three Fiber + Three.js).
- **Textures & Post-Processing:**
  - Baked PBR maps (Albedo, Roughness, Normal, AO).
  - Aged deckle-edge parchment texture with subtle grain/stains for the page surfaces.
  - Live high-DPI **`CanvasTexture`** (e.g. `1024×1408` per page) mapped onto gently curved 3D page geometry so ink bends with the paper and receives real candlelight/shadows.
  - Subtle atmospheric dust motes drifting inside the candlelight cone, soft vignette, and very faint film grain.
- **Lighting Mood (Restrained Dark Horror):**
  - Near-black background (`#040405`).
  - Primary warm flickering candle point light casting soft shadows across spine and inkwell (organic multi-sine/noise flicker, never harsh strobing).
  - Very dim cold-blue rim fill (`#0e141c`) so black leather keeps crisp edge separation.
  - **Dynamic beat:** Right after user's ink vanishes and before a reply writes back, candle flame dips slightly and shadows stretch across the desk.

---

## 4. Controls & GTA-6-Realism-Style Diegetic UI

- **Visual Style for Prompts:** Minimal, ultra-grounded, cinematic **GTA 6 realism-style** PlayStation prompts — crisp translucent dark circular/pill glyphs, razor-thin frosted border, subtle backdrop blur, clean condensed typography, quiet opacity transitions. Never cartoonish, neon, or bulky arcade HUDs.
- **Core PlayStation-Style Prompts:**
  - `✕` — **Open Diary / Write** (mouse click on book, `Enter`, or `X` when closed).
  - `○` — **Close Diary / Step Back** (`Esc`, or `O` *only* when not actively typing inside the page so typing the letter `"o"` never closes the book).
  - `△` (optional) — **Mute / Unmute ambient foley** (`M` when not typing).
- **Keyboard Shortcuts & Mode Separation:**
  - **State A — Desk Idle (book closed):**
    - `WASD` / Arrow keys: subtle constrained head-look / lean slightly left, right, closer, or back over the desk.
    - `X` / `Enter` / Click book: smoothly hinge cover open and glide camera into intimate reading angle.
  - **State B — Book Open / Page Reading Mode:**
    - `Q` / `E` (or `←` / `→` when text input is not focused): turn previous / next page with animated paper curl + soft page-turn sound.
    - `WASD`: slight intimate inspection pan over the open pages.
    - `Enter` or Click right page: enter **Writing Mode** (cursor appears on the right page).
    - `O` / `Esc`: close cover and smoothly pull back to Desk Idle.
  - **State C — Writing Mode (active text input):**
    - All letter keys (including `w`, `a`, `s`, `d`, `o`, `q`, `e`, `x`) type **strictly** onto the right page — **no shortcut steals keystrokes**.
    - `Enter`: submits the question/entry and triggers the ink-fade sequence. (`Shift+Enter` for newline if multiline is enabled.)
    - `Esc`: exits Writing Mode back to Reading Mode (second `Esc` closes the book).
  - **Mobile / Touch:** Tapping the right page focuses a hidden `<textarea>` to invoke the soft keyboard cleanly; swipe left/right turns pages.

---

## 5. Typography (Final Picks)

- **Opening Title Font:** **`Cinzel`** (wide letter-spacing, muted parchment/aged-brass tone, subtle settle-in animation). Runner-up if a rougher carved stone vibe is ever wanted: `Metamorphous`.
- **In-Book Handwriting Fonts (self-hosted `.woff2`):**
  - User's typed text: **`IM Fell English`** in warm dark sepia-brown ink (`#1f140d`).
  - Diary's reply: **`IM Fell English Italic`** in sharper dark iron-gall black ink.
- **Diegetic Prompt / UI Font:** **`Barlow Condensed`** (ultra-grounded minimal PlayStation `✕` / `○` / `Q` / `E` labels).

---

## 6. Ink Fade & Reply Timing (UX)

Never vanish text *while* the user is still mid-sentence. Trigger after **`Enter`** (or an optional ~4–5s idle pause after punctuation):

1. **`0.0 – 0.4s`:** Ink darkens slightly and settles into parchment grain.
2. **`0.4 – 3.2s`:** Dissolves organically from outer edges inward using a **seeded noise-mask capillary ink-bleed fade** (not a cheap linear CSS opacity fade).
3. **`3.2 – 4.0s`:** Silent beat — candle flame dips subtly, shadows lengthen toward the book.
4. **`4.0s+`:** Reply writes itself **letter-by-letter** in darker iron-gall ink with faint quill-scratch ticks. Stays legible until the user writes again or turns the page.

---

## 7. Q&A Brain Architecture (NO Rule-Based Gothic Persona)

The user explicitly **does NOT** want a hardcoded rule-based gothic persona.

### Primary: Local LLM Connector (Optional — Does NOT Need a 24/7 Server)
- **Important clarification:** No, a local LLM server does **not** have to run all the time.
- **Recommended behavior:**
  1. **Graceful automatic detection:** On question submit, check quickly (e.g. short timeout ~300–500ms) whether a local endpoint (`http://127.0.0.1:...`, e.g. Ollama / `llama.cpp` running an official small open-weights model such as Gemma, Llama, or Qwen) is alive.
  2. **If offline/not started → instantly fall back to Memory Echo (below).** Zero error popups, zero waiting, zero background RAM used on days you don't run it.
  3. **Optional convenience modes if you later want LLM replies:**
     - *On-demand PC launcher:* A 1-click script to start Ollama with `OLLAMA_KEEP_ALIVE=5m` (unloads model from RAM/VRAM automatically after 5 minutes idle).
     - *Or evaluate in-browser WebGPU later:* Zero server at all (runs an official quantized model directly inside the browser tab via WebGPU), at the cost of a ~0.6–2.5 GB one-time cached download and requiring a decent GPU.
- Ground any LLM prompt strictly with **retrieved matching arKive memories** (local RAG) so answers stay truthful to the user's real diary rather than making up events.

### Always-On Fallback: Memory Echo (Local Search Over arKive Data)
- Searches the user's imported **arKive** diary entries **100% locally in the browser** (zero servers, zero downloads, zero external calls).
- Supports **English, Telugu script (`\u0C00-\u0C7F`), and mixed Telugu + English (Tenglish)** matching — can reuse normalization/stopword ideas from `d:\KARTIK\Projs\Pvt-Diary\src\utils\suggestions\`.
- Ranks relevant past entries by keywords, date references (e.g. `"last December"`, `"May"`, `"2026"`), space name, and tags, then renders a concise grounded answer/excerpt quoting the actual entry date, title, and key matching line in the diary's handwriting.
- When no entry matches, responds honestly with a restrained message (e.g. *"No page remembers that yet."*) — never fabricates memories.

---

## 8. Integration With arKive (`Pvt-Diary`)

Keep this project **standalone** (do not bloat or couple `Pvt-Diary`'s main bundle):

- **Primary data input (recommended, offline & safest):**
  - Import an **arKive JSON v2 export** (from arKive → Settings → Data & Backups → Export JSON).
  - Store parsed entries locally in **IndexedDB** inside this app (never leaves the device; add a clear **Clear local archive** control).
  - Relevant arKive export fields:
    - `posts`: `id`, `title`, `subtitle`, `body` (HTML from TipTap), `date_tag` (`YYYY-MM-DD`), `published_at`, `created_at`, `space_id`, `is_draft`, `passphrase_hash`, `is_time_locked`.
    - `spaces`: `id`, `name`.
    - `tags`: `id`, `name`.
  - **Security rules:**
    - Respect `passphrase_hash` (locked posts) and `is_time_locked` — skip them unless the user explicitly unlocks them.
    - Strip HTML safely before indexing/displaying on `CanvasTexture` (no `innerHTML` injection).
    - Never connect directly to arKive's D1 database or store database credentials in the frontend.
- **Optional future enhancement:** Authenticated read-only sync against arKive's HTTP API (requires adding this app's origin to arKive's CORS allowlist and normal user session auth).

---

## 9. Build Status & Next Milestones

- [x] **Finalize name + typography:** **Palimpsest**, `Cinzel` + `IM Fell English` / `IM Fell English Italic` + `Barlow Condensed`.
- [x] **Blender Asset Pass (Blender 5.3.1 via MCP):**
  - Master file: `blender/palimpsest_diary.blend` (19,237 verts, 18,506 faces)
  - Exported runtime asset: `assets/models/palimpsest_scene.glb` (4.1 MB, Y-up, embedded PBR textures)
  - Beauty renders: `assets/renders/palimpsest_closed.png`, `assets/renders/palimpsest_open.png`
  - Key Three.js hinge rig (Blender Z-up → glTF Y-up, so Blender `rotY` maps to Three.js `rotZ` / verify in scene):
    - `Diary_Root` (open: `x = 0`, closed: shift left `x = -0.105` in Blender coords)
    - `Diary_FrontCover_Hinge` (open: `0`, closed: `180°` around spine axis)
    - `Diary_LeftPage_Hinge` (open: `0`, closed: `180°` around spine axis)
    - `Diary_Spine_Hinge` (open: `0`, closed: `90°` around spine axis — wraps 5 raised cord ridges along left edge)
    - `Diary_TurningPage_Hinge` / `Diary_TurningPage` (hidden at rest, flip during `Q`/`E`)
    - Live `CanvasTexture` UV targets: `Diary_LeftPage_Active` (`Mat_PageLeft_Active`) and `Diary_RightPage_Active` (`Mat_PageRight_Active`), clean `0..1` UVs
    - Dynamic candle flame anchor: `Candle_Flame` (exclude from shadow casting)
- [ ] **Three.js Scene & Lighting:** `100dvh` zero-scroll canvas, shadows, organic candle flicker, subtle dust motes, camera states (Desk Idle / Reading / Writing).
- [ ] **GTA-6-Style `✕` / `○` / `Q` / `E` UI & State Machine:** Strict separation between look/page-turn shortcuts and active keyboard typing.
- [ ] **CanvasTexture Calligraphy + Noise-Mask Ink Fade:** Self-hosted fonts, curved page projection, fade-after-Enter sequence, candle dip, letter-by-letter reply write-back, subtle Web Audio foley.
- [ ] **arKive JSON Importer + Memory Echo + Optional `127.0.0.1` LLM Connector:** IndexedDB storage, multilingual EN/TE/Tenglish retrieval, automatic zero-server fallback. Recommended local model for this laptop (Ryzen 5 5500U, ~7.3 GB usable RAM, CPU-only): Ollama with **`qwen3:4b`** or **`qwen2.5:3b`** using **local RAG** over arKive entries (not fine-tuning).
- [ ] **Polish & Performance Pass:** Frame-time profiling, mobile tap-to-type textarea, low-motion fallback, optional Draco/Meshopt compression.

---

## 10. Remaining Open Decisions

- Optional LLM install confirmation: install Ollama + `qwen2.5:3b` (lighter on 8 GB RAM) vs `qwen3:4b` (stronger Telugu fluency, tighter RAM headroom), both with automatic fallback to Memory Echo when stopped.
- Whether page-turning (`Q`/`E`) should flip through **your session Q&A history**, **imported arKive memories**, or both (e.g. left page = past memory echo / history, right page = active question).
