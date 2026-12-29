// Self-hosted fonts (strictly local, zero external requests)
import '@fontsource/meddon/400.css';
import '@fontsource/la-belle-aurore/400.css';
import '@fontsource/cinzel/500.css';
import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/noto-serif-telugu/400.css';
import './styles.css';

import { foley } from './audio/foley.js';
import { PageCanvasRig } from './diary/pageCanvas.js';
import { PalimpsestScene } from './diary/scene.js';
import { generateChapterCards } from './memory/chapters.js';
import {
  askCloudWorker,
  checkCloudStatus,
  clearCloudSession,
  getCloudUrl,
  isSitePasswordMode,
  unlockCloudWorker,
  uploadCuratedToCloud,
} from './memory/cloud.js';
import { decryptArchivePayload, encryptArchivePayload } from './memory/crypto.js';
import { formatHumanDate } from './memory/dateParser.js';
import { embedMissingEntries, embedText, pickEmbedModel } from './memory/embeddings.js';
import { probeOllama, streamOllamaReply, warmupOllama } from './memory/ollama.js';
import { buildMemoryEchoReply, findOnThisDayEntry, retrieveEntries } from './memory/retriever.js';
import {
  clearArchive,
  loadArchive,
  mergeArchiveEntries,
  parseArkiveExport,
  parsePlainTextNotebook,
  parseRedditExport,
  saveChapters,
} from './memory/store.js';

const ONBOARD_KEY = 'diary-onboarded-v1';

const STATES = {
  DESK_IDLE: 'DESK_IDLE',
  READING: 'READING',
  WRITING: 'WRITING',
  ABSORBING: 'ABSORBING',
  THINKING_BEAT: 'THINKING_BEAT',
  TURNING_TO_MEMORY: 'TURNING_TO_MEMORY',
  EMERGING: 'EMERGING',
  HOLDING_REPLY: 'HOLDING_REPLY',
  FADING_REPLY: 'FADING_REPLY',
};

// DOM references
const canvas = document.getElementById('scene-canvas');
const titleOverlay = document.getElementById('title-overlay');
const inkInput = document.getElementById('ink-input');
const statusLine = document.getElementById('status-line');
const btnTouchSend = document.getElementById('btn-touch-send');
const btnPlainRead = document.getElementById('btn-plain-read');
const btnCloseBook = document.getElementById('btn-close-book');
const btnArchive = document.getElementById('btn-archive');
const btnMute = document.getElementById('btn-mute');
const plainReader = document.getElementById('plain-reader');
const plainReaderDate = document.getElementById('plain-reader-date');
const plainReaderText = document.getElementById('plain-reader-text');
const plainReaderClose = document.getElementById('plain-reader-close');
const plainReaderCopy = document.getElementById('plain-reader-copy');
const archiveDrawer = document.getElementById('archive-drawer');
const archiveClose = document.getElementById('archive-close');
const archiveStats = document.getElementById('archive-stats');
const llmStatusEl = document.getElementById('llm-status');
const fileArkive = document.getElementById('file-arkive');
const fileReddit = document.getElementById('file-reddit');
const fileNotebook = document.getElementById('file-notebook');
const fileEncrypted = document.getElementById('file-encrypted');
const btnBuildIndex = document.getElementById('btn-build-index');
const btnTestLlm = document.getElementById('btn-test-llm');
const btnExportEnc = document.getElementById('btn-export-enc');
const btnClearArchive = document.getElementById('btn-clear-archive');
const cloudUrlInput = document.getElementById('cloud-url');
const cloudPassInput = document.getElementById('cloud-password');
const btnCloudUnlock = document.getElementById('btn-cloud-unlock');
const btnCloudSync = document.getElementById('btn-cloud-sync');
const btnCloudLock = document.getElementById('btn-cloud-lock');
const cloudStatusEl = document.getElementById('cloud-status');
const dropOverlay = document.getElementById('drop-overlay');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingFill = document.getElementById('loading-fill');
const siteLock = document.getElementById('site-lock');
const siteLockForm = document.getElementById('site-lock-form');
const siteLockInput = document.getElementById('site-lock-input');
const siteLockError = document.getElementById('site-lock-error');

let siteLocked = false;

// App state
let state = STATES.DESK_IDLE;
let archiveEntries = [];
let archiveMeta = null;
let archiveChapters = [];
let ollamaStatus = { online: false, model: null, base: null, installed: [] };
let cloudStatus = { unlocked: false, online: false };
let conversationHistory = []; // Last 3 turns for follow-up memory

let currentSpreadDate = new Date().toISOString().slice(0, 10);
let hasCheckedAnniversary = false;
let currentTyped = '';
let absorbTimer = 0;
let inkSeed = 1.7;
let latestReplyObj = null;
let streamStarted = false;
let streamedText = '';
let streamHeader = '';
let emergeTarget = 0;
let emergeShown = 0;
let replyHoldTimer = 0;
let replyHoldDuration = 7.5;
let replyFadeTimer = 0;
let statusClearTimer = null;
let activeStreamPromise = null;
let activeRetrieval = null;
let activeQuestion = '';
let didFlipForCurrentReply = false;
let hasOnboarded = Boolean(localStorage.getItem(ONBOARD_KEY));

const heldKeys = new Set();

function showStatus(msg, durationMs = 0) {
  if (statusClearTimer) {
    clearTimeout(statusClearTimer);
    statusClearTimer = null;
  }
  if (!msg) {
    statusLine.classList.remove('is-visible');
    return;
  }
  statusLine.textContent = msg;
  statusLine.classList.add('is-visible');
  if (durationMs > 0) {
    statusClearTimer = setTimeout(() => {
      statusLine.classList.remove('is-visible');
    }, durationMs);
  }
}

function computePageJump(fromIsoDate, targetEntry) {
  if (!targetEntry || !targetEntry.date) return { count: 0, dir: 1 };
  const tFrom = Date.parse(`${fromIsoDate || new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const tTarget = Date.parse(`${targetEntry.date}T00:00:00Z`);
  if (Number.isNaN(tFrom) || Number.isNaN(tTarget)) return { count: 3, dir: 1 };
  const diffDays = Math.round((tFrom - tTarget) / 86400000);
  if (diffDays === 0) return { count: 0, dir: 1 };
  const dir = diffDays > 0 ? 1 : -1;
  const absDays = Math.abs(diffDays);
  let count = 2;
  if (absDays <= 2) count = 2;
  else if (absDays <= 7) count = 3;
  else if (absDays <= 21) count = 4;
  else if (absDays <= 45) count = 5;
  else if (absDays <= 95) count = 7;
  else if (absDays <= 180) count = 8;
  else count = 10;
  return { count, dir };
}

function updateControls() {
  titleOverlay.classList.toggle('is-hidden', state !== STATES.DESK_IDLE);
  btnCloseBook.hidden = state === STATES.DESK_IDLE;
  btnPlainRead.hidden = !latestReplyObj || state === STATES.DESK_IDLE || state === STATES.WRITING;
  btnTouchSend.hidden = state !== STATES.WRITING;
  btnMute.textContent = foley.muted ? 'Muted' : 'Sound';
}

function renderArchiveInfo() {
  if (archiveEntries.length === 0) {
    archiveStats.textContent = 'No pages bound yet.';
  } else {
    const parts = [];
    if (archiveMeta?.arkiveCount) parts.push(`${archiveMeta.arkiveCount} arKive`);
    if (archiveMeta?.redditCount) parts.push(`${archiveMeta.redditCount} Reddit`);
    if (archiveMeta?.notebookCount) parts.push(`${archiveMeta.notebookCount} notebook`);
    const breakdown = parts.length > 0 ? ` (${parts.join(', ')})` : '';
    const chNote = archiveChapters.length > 0 ? ` · ${archiveChapters.length} life chapters` : '';
    const vecNote = archiveMeta?.vectorCount ? ` · ${archiveMeta.vectorCount} embedded` : '';
    const skipped = (archiveMeta?.skippedLocked || 0) + (archiveMeta?.skippedDrafts || 0);
    const skipNote = skipped > 0 ? ` · ${skipped} locked/draft skipped` : '';
    archiveStats.textContent = `${archiveEntries.length} entries indexed${breakdown}${chNote}${vecNote}${skipNote}.`;
  }

  const embedModel = pickEmbedModel(ollamaStatus.installed || []);
  if (cloudStatus.unlocked) {
    llmStatusEl.textContent = `Voice: Cloudflare Workers AI · ${cloudStatus.chatModel || 'llama-3.1-8b'}`;
  } else if (isSitePasswordMode()) {
    llmStatusEl.textContent = 'Voice: locked behind diary password.';
  } else if (!ollamaStatus.online) {
    llmStatusEl.textContent = 'Voice: local Ollama offline · quiet fallback active';
  } else if (!ollamaStatus.model) {
    llmStatusEl.textContent = 'Voice: Ollama running, no model pulled yet';
  } else {
    llmStatusEl.textContent = `Voice: local Ollama · ${ollamaStatus.model}${embedModel ? ` + ${embedModel}` : ''}`;
  }

  btnCloudSync.hidden = !cloudStatus.unlocked;
  btnCloudLock.hidden = !cloudStatus.unlocked;
  if (cloudStatus.unlocked) {
    cloudStatusEl.textContent = `Cloud link: unlocked (${cloudStatus.entries ?? '?'} cloud entries, ${cloudStatus.chapters ?? '?'} chapters).`;
  } else if (getCloudUrl()) {
    cloudStatusEl.textContent = 'Cloud link: locked — enter password to access.';
  } else {
    cloudStatusEl.textContent = 'Cloud link: not connected.';
  }
}

async function refreshCloud() {
  cloudStatus = await checkCloudStatus();
  renderArchiveInfo();
}

async function refreshOllama() {
  // Never probe http://127.0.0.1 on the deployed HTTPS Pages site!
  if (isSitePasswordMode()) {
    ollamaStatus = { online: false, model: null, base: null, installed: [] };
    renderArchiveInfo();
    return;
  }
  ollamaStatus = await probeOllama();
  renderArchiveInfo();
  if (ollamaStatus.online && ollamaStatus.model) {
    warmupOllama(ollamaStatus);
  }
}

function closeDiary() {
  if (state === STATES.DESK_IDLE) return;
  state = STATES.DESK_IDLE;
  inkInput.blur();
  scene3d.setMode('DESK_IDLE');
  scene3d.setQuillState('rest');
  scene3d.setCandleDip(0);
  scene3d.setThinkPulse(0);
  foley.playLeatherCreak(false);
  showStatus('');
  updateControls();
}

function openDiary() {
  foley.unlock();
  if (state !== STATES.DESK_IDLE) return;
  state = STATES.READING;
  scene3d.setMode('READING');
  scene3d.setQuillState('rest');
  foley.playLeatherCreak(true);
  pageRig.renderLeftPage();

  // P1 #5: Silent "On This Day" anniversary flip (only once per visit, only when archive has a match!)
  if (!hasCheckedAnniversary && archiveEntries.length > 0) {
    hasCheckedAnniversary = true;
    const anniv = findOnThisDayEntry(archiveEntries);
    if (anniv && !latestReplyObj) {
      currentSpreadDate = anniv.date;
      const jump = computePageJump(new Date().toISOString().slice(0, 10), anniv);
      if (jump.count > 0) {
        setTimeout(() => {
          if (state !== STATES.READING) return;
          scene3d.triggerPageCascade(Math.min(5, jump.count), jump.dir, {
            onSheetFlip: (_i, _t, isFinal) => foley.playPageSheetFlip(isFinal ? 1.0 : 0.72, isFinal),
            onComplete: () => {
              showStatus(`Turned to ${formatHumanDate(anniv.date)}.`, 3400);
            },
          });
        }, 420);
      }
      updateControls();
      return;
    }
  }

  if (!latestReplyObj) {
    pageRig.clearRightUser();
    pageRig.clearRightReply();
    scene3d.setFadeProgress(1.0);
    scene3d.setReplyReveal(0.0);
  }
  updateControls();
}

function enterWritingMode(seedChar = null) {
  foley.unlock();
  state = STATES.WRITING;
  currentTyped = seedChar ?? '';
  inkInput.value = currentTyped;
  scene3d.setMode('WRITING');
  scene3d.setFadeProgress(0.0);
  scene3d.setReplyReveal(0.0);
  scene3d.setThinkPulse(0);
  pageRig.renderLeftPage();
  pageRig.clearRightReply();
  const uv = pageRig.renderUserTyping(currentTyped);
  scene3d.setQuillState(seedChar ? 'writing' : 'hover', uv, Boolean(seedChar));
  foley.playInkDip();
  requestAnimationFrame(() => inkInput.focus());

  // P0 #3: One-time whisper hint on very first write; vanishes permanently after first submit
  if (!hasOnboarded) {
    showStatus('Press Enter to seal your ink.', 4200);
  } else {
    showStatus('');
  }
  updateControls();
}

function exitWritingMode() {
  inkInput.blur();
  state = STATES.READING;
  scene3d.setMode('READING');
  scene3d.setQuillState('rest');
  showStatus('');
  updateControls();
}

function launchOllamaStream(question, retrieval) {
  streamStarted = false;
  streamedText = '';
  streamHeader = retrieval.matches[0]?.entry?.date ? formatHumanDate(retrieval.matches[0].entry.date) : '';
  emergeShown = 0;
  emergeTarget = 0;

  activeStreamPromise = (async () => {
    // 1. If on deployed cloud site OR a cloud session is unlocked, use Cloudflare Workers AI
    if (cloudStatus.unlocked) {
      const cloudReply = await askCloudWorker({ question, history: conversationHistory });
      if (cloudReply?.text) {
        streamedText = cloudReply.text;
        streamHeader = cloudReply.sourceEntry?.date ? formatHumanDate(cloudReply.sourceEntry.date) : '';
        streamStarted = true;
        return cloudReply;
      }
      if (isSitePasswordMode()) {
        const msg = cloudReply?.error
          ? `Error: ${cloudReply.error}`
          : 'The voice did not answer just now. Try again in a moment.';
        streamedText = msg;
        streamHeader = '';
        streamStarted = true;
        return { text: msg, sourceEntry: null, mode: 'cloud-error' };
      }
    }

    // 2. Local Ollama mode only when NOT on the deployed shared cloud site
    if (!isSitePasswordMode() && (!ollamaStatus.online || !ollamaStatus.model)) {
      ollamaStatus = await probeOllama();
      renderArchiveInfo();
    }

    let finalRetrieval = retrieval;
    if (ollamaStatus.online && pickEmbedModel(ollamaStatus.installed || [])) {
      const qEmb = await embedText(question, ollamaStatus);
      if (qEmb?.vector) {
        finalRetrieval = retrieveEntries(question, archiveEntries, 4, {
          queryVector: qEmb.vector,
          chapters: archiveChapters,
        });
        activeRetrieval = finalRetrieval;
        streamHeader = finalRetrieval.matches[0]?.entry?.date
          ? formatHumanDate(finalRetrieval.matches[0].entry.date)
          : '';
      }
    }

    if (ollamaStatus.online && ollamaStatus.model) {
      const result = await streamOllamaReply({
        question,
        matches: finalRetrieval.matches,
        chapters: finalRetrieval.matchedChapters || [],
        dateIntent: finalRetrieval.dateIntent,
        totalEntries: archiveEntries.length,
        history: conversationHistory,
        status: ollamaStatus,
        onChunk: (partial) => {
          streamedText = partial;
          streamStarted = true;
          if (state === STATES.EMERGING) {
            pageRig.renderFullReply(streamedText, streamHeader);
            emergeTarget = 1.0;
          }
        },
      });
      if (result && result.text) return result;
    }

    if (isSitePasswordMode() && !cloudStatus.unlocked) {
      const msg = 'This ledger is locked. Refresh and enter the password to ask.';
      streamedText = msg;
      streamHeader = '';
      streamStarted = true;
      return { text: msg, sourceEntry: null, mode: 'cloud-locked' };
    }

    const echo = buildMemoryEchoReply(question, finalRetrieval, archiveEntries.length);
    if (!streamStarted && echo?.text) {
      streamedText = echo.text;
      streamHeader = echo.sourceEntry?.date ? formatHumanDate(echo.sourceEntry.date) : '';
      streamStarted = true;
    }
    return echo;
  })();
}

function startEmergingStream() {
  state = STATES.EMERGING;
  scene3d.setThinkPulse(0);
  scene3d.setCandleDip(0);
  scene3d.setFadeProgress(1.0);
  scene3d.setQuillState('rest');
  scene3d.setMode('READING');
  emergeShown = 0.0;
  emergeTarget = 1.0;
  scene3d.setReplyReveal(0.0, 2.1 + Math.random() * 14.0);
  foley.playInkRiseWhisper();

  if (streamedText) {
    pageRig.renderFullReply(streamedText, streamHeader);
  }
  updateControls();

  activeStreamPromise?.then((finalObj) => {
    if (!finalObj) return;
    streamedText = finalObj.text;
    streamHeader = finalObj.sourceEntry?.date ? formatHumanDate(finalObj.sourceEntry.date) : '';
    if (finalObj.sourceEntry?.date) currentSpreadDate = finalObj.sourceEntry.date;
    pageRig.renderFullReply(finalObj.text, streamHeader);
    latestReplyObj = finalObj;
    conversationHistory.push({ question: activeQuestion, reply: finalObj.text });
    if (conversationHistory.length > 3) conversationHistory.shift();
    emergeTarget = 1.0;
    updateControls();
  });
}

function submitQuestion() {
  const question = currentTyped.trim();
  if (!question) return;

  if (!hasOnboarded) {
    hasOnboarded = true;
    localStorage.setItem(ONBOARD_KEY, '1');
  }

  foley.unlock();
  inkInput.blur();
  activeQuestion = question;
  didFlipForCurrentReply = false;
  state = STATES.ABSORBING;
  absorbTimer = 0;
  inkSeed = 1.1 + Math.random() * 19.0;
  pageRig.renderUserTyping(question);
  pageRig.clearRightReply();
  scene3d.setMode('WRITING');
  scene3d.setFadeProgress(0.0, inkSeed);
  scene3d.setReplyReveal(0.0, inkSeed);
  scene3d.setThinkPulse(0);
  scene3d.setQuillState('rest');
  foley.playFadeWhisper();
  showStatus('');
  updateControls();

  activeRetrieval = retrieveEntries(question, archiveEntries, 4, { chapters: archiveChapters });
  launchOllamaStream(question, activeRetrieval);
}

async function handleImportFile(file, kind = 'auto') {
  if (!file) return;
  try {
    const raw = await file.text();
    const lower = file.name.toLowerCase();

    if (kind === 'encrypted' || lower.endsWith('.palimp')) {
      const pass = window.prompt('Enter passphrase to unlock this encrypted backup:');
      if (!pass) return;
      const decrypted = await decryptArchivePayload(raw, pass);
      const res = await mergeArchiveEntries(decrypted.entries || [], decrypted.meta || {});
      archiveEntries = res.entries;
      archiveMeta = res.meta;
      renderArchiveInfo();
      showStatus(`Unlocked ${archiveEntries.length} entries locally.`, 3200);
      return;
    }

    if (kind === 'notebook' || lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) {
      const era = window.prompt('Label this notebook era (e.g. childhood, school, college, journal):', 'childhood') || 'journal';
      const parsed = parsePlainTextNotebook(raw, file.name, era.trim());
      const res = await mergeArchiveEntries(parsed.entries, {});
      archiveEntries = res.entries;
      archiveMeta = res.meta;
      renderArchiveInfo();
      showStatus(`Bound ${parsed.addedCount} ${era} notes locally.`, 3400);
      return;
    }

    if (kind === 'reddit' || lower.endsWith('.csv')) {
      const parsed = parseRedditExport(raw, file.name);
      const res = await mergeArchiveEntries(parsed.entries, {});
      archiveEntries = res.entries;
      archiveMeta = res.meta;
      renderArchiveInfo();
      showStatus(`Bound ${parsed.addedCount} Reddit items locally.`, 3200);
      return;
    }

    // Try arKive JSON v2 first, fall back to Reddit JSON
    let merged;
    try {
      const parsed = parseArkiveExport(raw);
      merged = await mergeArchiveEntries(parsed.entries, parsed.meta);
    } catch {
      const parsed = parseRedditExport(raw, file.name);
      merged = await mergeArchiveEntries(parsed.entries, {});
    }
    archiveEntries = merged.entries;
    archiveMeta = merged.meta;
    if (archiveEntries[0]?.date) currentSpreadDate = archiveEntries[0].date;
    renderArchiveInfo();
    showStatus(`${archiveEntries.length} entries bound locally.`, 3200);
  } catch (err) {
    showStatus(`Could not bind file: ${err.message}`, 4200);
  }
}

const pageRig = new PageCanvasRig();
const scene3d = new PalimpsestScene(canvas, pageRig, {
  onProgress: (pct) => {
    loadingFill.style.width = `${Math.max(10, Math.round(pct))}%`;
  },
  onClickBook: () => {
    if (!siteLocked && archiveDrawer.hidden && plainReader.hidden) openDiary();
  },
  onClickRightPage: () => {
    if (
      !siteLocked &&
      archiveDrawer.hidden &&
      plainReader.hidden &&
      (state === STATES.READING || state === STATES.WRITING || state === STATES.HOLDING_REPLY || state === STATES.FADING_REPLY)
    ) {
      enterWritingMode();
    }
  },
});
scene3d.onCandleCrackle = () => foley.playCandleCrackle();

scene3d.externalTick = (dt) => {
  if (state === STATES.DESK_IDLE || state === STATES.READING) {
    let lx = 0;
    let ly = 0;
    if (heldKeys.has('ArrowLeft')) lx -= 1;
    if (heldKeys.has('ArrowRight')) lx += 1;
    if (heldKeys.has('ArrowUp')) ly += 1;
    if (heldKeys.has('ArrowDown')) ly -= 1;
    scene3d.setLookInput(lx, ly);
  } else {
    scene3d.setLookInput(0, 0);
  }

  if (state === STATES.ABSORBING) {
    absorbTimer += dt;
    scene3d.setFadeProgress(Math.min(1, absorbTimer / 2.15), inkSeed);

    if (absorbTimer >= 2.15) {
      state = STATES.THINKING_BEAT;
      absorbTimer = 0;
      scene3d.setCandleDip(1.0);
      scene3d.setQuillState('dipping');
      scene3d.setThinkPulse(1.0);
      foley.playInkDip();
    }
  } else if (state === STATES.THINKING_BEAT) {
    absorbTimer += dt;
    // Start flipping/emerging as soon as the 0.55s beat passes AND either streaming token arrived OR fallback resolved
    if (absorbTimer >= 0.55 && (streamStarted || absorbTimer >= 1.2)) {
      const targetEntry = activeRetrieval?.matches?.[0]?.entry || null;
      const jump = computePageJump(currentSpreadDate, targetEntry);
      if (targetEntry && jump.count > 0 && !didFlipForCurrentReply) {
        didFlipForCurrentReply = true;
        state = STATES.TURNING_TO_MEMORY;
        scene3d.setThinkPulse(0);
        scene3d.setCandleDip(0);
        scene3d.setMode('READING');
        pageRig.clearRightUser();
        pageRig.clearRightReply();
        scene3d.triggerPageCascade(jump.count, jump.dir, {
          onSheetFlip: (_i, _t, isFinal) => foley.playPageSheetFlip(isFinal ? 1.15 : 0.78 + Math.random() * 0.25, isFinal),
          onComplete: () => {
            if (streamStarted) startEmergingStream();
            else {
              state = STATES.THINKING_BEAT;
              scene3d.setThinkPulse(1.0);
            }
          },
        });
      } else if (streamStarted) {
        startEmergingStream();
      } else {
        // Keep breathing damp-paper pulse softly until first token lands!
        scene3d.setThinkPulse(1.0);
      }
    }
  } else if (state === STATES.EMERGING) {
    // Gently advance organic fiber-emergence wave smoothly across the reply
    emergeShown = Math.min(emergeTarget, emergeShown + dt * 0.42);
    scene3d.setReplyReveal(emergeShown);
    if (emergeShown >= 1.0 && latestReplyObj) {
      // Scale reading hold time comfortably to reply word count (~6.5s to ~13s)
      const words = String(latestReplyObj.text || '').trim().split(/\s+/).filter(Boolean).length;
      replyHoldDuration = Math.max(6.5, Math.min(13.0, 4.0 + words * 0.14));
      replyHoldTimer = 0;
      state = STATES.HOLDING_REPLY;
      updateControls();
    }
  } else if (state === STATES.HOLDING_REPLY) {
    // Pause fade timer if the visitor opened the plain-text reader sheet
    if (plainReader.hidden && archiveDrawer.hidden) {
      replyHoldTimer += dt;
      if (replyHoldTimer >= replyHoldDuration) {
        state = STATES.FADING_REPLY;
        replyFadeTimer = 0;
        foley.playFadeWhisper();
      }
    }
  } else if (state === STATES.FADING_REPLY) {
    replyFadeTimer += dt;
    const p = Math.max(0, 1.0 - replyFadeTimer / 2.6);
    scene3d.setReplyReveal(p);
    if (p <= 0) {
      pageRig.clearRightReply();
      scene3d.setReplyReveal(0.0);
      state = STATES.READING;
      updateControls();
    }
  }
};

window.addEventListener('keydown', (ev) => {
  if (siteLocked) return;
  if (!plainReader.hidden) {
    if (ev.key === 'Escape') plainReader.hidden = true;
    return;
  }
  if (!archiveDrawer.hidden) {
    if (ev.key === 'Escape') {
      archiveDrawer.hidden = true;
      updateControls();
    }
    return;
  }

  if (state === STATES.WRITING) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      exitWritingMode();
      return;
    }
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      submitQuestion();
      return;
    }
    if (document.activeElement !== inkInput && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      inkInput.focus();
    }
    return;
  }

  heldKeys.add(ev.code);

  if (state === STATES.DESK_IDLE) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      openDiary();
    }
    return;
  }

  if (state === STATES.READING || state === STATES.HOLDING_REPLY || state === STATES.FADING_REPLY) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      closeDiary();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      enterWritingMode();
    } else if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.length === 1) {
      ev.preventDefault();
      enterWritingMode(ev.key);
    }
  }
});

window.addEventListener('keyup', (ev) => {
  heldKeys.delete(ev.code);
});

inkInput.addEventListener('input', () => {
  if (state !== STATES.WRITING) return;
  foley.unlock();
  currentTyped = inkInput.value;
  const uv = pageRig.renderUserTyping(currentTyped);
  scene3d.setQuillState('writing', uv, true);
  foley.playQuillScratch(false);
});

btnTouchSend.addEventListener('click', () => submitQuestion());

btnPlainRead.addEventListener('click', () => {
  if (!latestReplyObj) return;
  plainReaderDate.textContent = latestReplyObj.sourceEntry?.date
    ? formatHumanDate(latestReplyObj.sourceEntry.date)
    : 'Response';
  plainReaderText.textContent = latestReplyObj.text;
  plainReader.hidden = false;
});
plainReaderClose.addEventListener('click', () => { plainReader.hidden = true; });
plainReader.addEventListener('click', (ev) => { if (ev.target === plainReader) plainReader.hidden = true; });
plainReaderCopy.addEventListener('click', async () => {
  if (!latestReplyObj?.text) return;
  try {
    await navigator.clipboard.writeText(latestReplyObj.text);
    plainReaderCopy.textContent = 'Copied';
    setTimeout(() => { plainReaderCopy.textContent = 'Copy text'; }, 1600);
  } catch {
    plainReaderCopy.textContent = 'Copy unavailable';
  }
});

btnCloseBook.addEventListener('click', () => {
  if (state === STATES.WRITING) exitWritingMode();
  else closeDiary();
});
btnArchive.addEventListener('click', () => {
  foley.unlock();
  archiveDrawer.hidden = false;
  refreshOllama();
});
btnMute.addEventListener('click', () => {
  foley.unlock();
  foley.toggleMute();
  updateControls();
});
archiveClose.addEventListener('click', () => {
  archiveDrawer.hidden = true;
  updateControls();
});
archiveDrawer.addEventListener('click', (ev) => {
  if (ev.target === archiveDrawer) {
    archiveDrawer.hidden = true;
    updateControls();
  }
});

fileArkive.addEventListener('change', (ev) => {
  const f = ev.target.files?.[0];
  if (f) handleImportFile(f, 'arkive');
  fileArkive.value = '';
});
fileReddit.addEventListener('change', (ev) => {
  const f = ev.target.files?.[0];
  if (f) handleImportFile(f, 'reddit');
  fileReddit.value = '';
});
fileNotebook.addEventListener('change', (ev) => {
  const f = ev.target.files?.[0];
  if (f) handleImportFile(f, 'notebook');
  fileNotebook.value = '';
});
fileEncrypted.addEventListener('change', (ev) => {
  const f = ev.target.files?.[0];
  if (f) handleImportFile(f, 'encrypted');
  fileEncrypted.value = '';
});

btnBuildIndex.addEventListener('click', async () => {
  if (archiveEntries.length === 0) {
    showStatus('Bind some entries first.', 2400);
    return;
  }
  btnBuildIndex.disabled = true;
  try {
    if (ollamaStatus.online && pickEmbedModel(ollamaStatus.installed || [])) {
      const embRes = await embedMissingEntries(archiveEntries, ollamaStatus, (done, total) => {
        llmStatusEl.textContent = `Embedding memories: ${done}/${total}…`;
      });
      if (embRes.updated.length > 0) {
        const merged = await mergeArchiveEntries(embRes.updated, {});
        archiveEntries = merged.entries;
        archiveMeta = merged.meta;
      }
    }
    const cards = await generateChapterCards(archiveEntries, ollamaStatus, (done, total, label) => {
      llmStatusEl.textContent = `Building chapter ${done}/${total}: ${label}…`;
    });
    archiveChapters = await saveChapters(cards);
    renderArchiveInfo();
    showStatus(`Built ${archiveChapters.length} life chapter cards.`, 3400);
  } catch (err) {
    showStatus(`Index failed: ${err.message}`, 3600);
  } finally {
    btnBuildIndex.disabled = false;
  }
});

btnCloudUnlock.addEventListener('click', async () => {
  const url = cloudUrlInput.value.trim();
  const pw = cloudPassInput.value;
  if (!url || !pw) {
    cloudStatusEl.textContent = 'Enter both Worker URL and password.';
    return;
  }
  try {
    cloudStatusEl.textContent = 'Unlocking…';
    await unlockCloudWorker(url, pw);
    cloudPassInput.value = '';
    await refreshCloud();
    showStatus('Cloud diary unlocked.', 2600);
  } catch (err) {
    cloudStatusEl.textContent = `Locked: ${err.message}`;
  }
});

btnCloudSync.addEventListener('click', async () => {
  if (archiveEntries.length === 0) {
    showStatus('Bind curated entries first.', 2400);
    return;
  }
  try {
    cloudStatusEl.textContent = 'Uploading & embedding on Cloudflare AI…';
    const res = await uploadCuratedToCloud(archiveEntries, archiveChapters);
    await refreshCloud();
    showStatus(`Synced ${res.storedEntries} entries & ${res.storedChapters} chapters.`, 3400);
  } catch (err) {
    cloudStatusEl.textContent = `Sync failed: ${err.message}`;
  }
});

btnCloudLock.addEventListener('click', () => {
  clearCloudSession();
  cloudStatus = { unlocked: false, online: Boolean(getCloudUrl()) };
  renderArchiveInfo();
  if (isSitePasswordMode()) {
    closeDiary();
    archiveDrawer.hidden = true;
    siteLocked = true;
    siteLock.hidden = false;
    requestAnimationFrame(() => siteLockInput.focus());
  }
  showStatus('Cloud session locked.', 2200);
});

window.addEventListener('dragover', (ev) => {
  ev.preventDefault();
  dropOverlay.hidden = false;
});
window.addEventListener('dragleave', (ev) => {
  if (ev.relatedTarget === null) dropOverlay.hidden = true;
});
window.addEventListener('drop', (ev) => {
  ev.preventDefault();
  dropOverlay.hidden = true;
  const f = ev.dataTransfer?.files?.[0];
  if (f) handleImportFile(f, 'auto');
});

btnTestLlm.addEventListener('click', async () => {
  if (isSitePasswordMode()) {
    llmStatusEl.textContent = 'Voice: checking cloud link…';
    await refreshCloud();
    return;
  }
  llmStatusEl.textContent = 'Voice: checking local Ollama…';
  await refreshOllama();
});

btnExportEnc.addEventListener('click', async () => {
  if (archiveEntries.length === 0) {
    showStatus('Nothing bound yet to export.', 2400);
    return;
  }
  const pass = window.prompt('Choose a passphrase to encrypt this backup:');
  if (!pass || pass.length < 4) return;
  try {
    const encrypted = await encryptArchivePayload({ entries: archiveEntries, meta: archiveMeta }, pass);
    const blob = new Blob([encrypted], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `diary-backup-${new Date().toISOString().slice(0, 10)}.palimp`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus('Encrypted backup saved.', 2600);
  } catch (err) {
    showStatus(`Export failed: ${err.message}`, 3600);
  }
});

btnClearArchive.addEventListener('click', async () => {
  await clearArchive();
  archiveEntries = [];
  archiveMeta = null;
  archiveChapters = [];
  latestReplyObj = null;
  conversationHistory = [];
  pageRig.clearRightReply();
  renderArchiveInfo();
  showStatus('Ledger cleared.', 2600);
  updateControls();
});

siteLockForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const pw = siteLockInput.value;
  if (!pw) return;
  siteLockError.textContent = '';
  try {
    await unlockCloudWorker(getCloudUrl(), pw);
    siteLockInput.value = '';
    siteLocked = false;
    await refreshCloud();
    foley.unlock();
    foley.playLeatherCreak(true);
    siteLock.classList.add('is-unsealed');
    setTimeout(() => {
      siteLock.hidden = true;
      siteLock.classList.remove('is-unsealed');
    }, 820);
  } catch (err) {
    siteLockError.textContent = err.message === 'Wrong password.'
      ? 'The seal does not yield.'
      : err.message;
    siteLockForm.classList.remove('is-shake');
    void siteLockForm.offsetWidth;
    siteLockForm.classList.add('is-shake');
    siteLockInput.select();
  }
});

async function init() {
  try {
    await document.fonts.ready;
    cloudUrlInput.value = getCloudUrl();
    const saved = await loadArchive().catch(() => ({ entries: [], meta: null, chapters: [] }));
    archiveEntries = saved.entries || [];
    archiveMeta = saved.meta || null;
    archiveChapters = saved.chapters || [];
    if (archiveEntries[0]?.date) currentSpreadDate = archiveEntries[0].date;
    renderArchiveInfo();
    refreshOllama();
    await refreshCloud();

    // Shared cloud deployment mode: gate the ENTIRE diary behind the front-door password seal!
    if (isSitePasswordMode() && !cloudStatus.unlocked) {
      siteLocked = true;
      siteLock.hidden = false;
      requestAnimationFrame(() => siteLockInput.focus());
    }

    await scene3d.load();
    updateControls();
    loadingOverlay.classList.add('is-done');
    setTimeout(() => {
      loadingOverlay.style.display = 'none';
    }, 850);
  } catch (err) {
    console.error('Failed to boot diary:', err);
    showStatus(`Boot error: ${err.message}`);
  }
}

init();
