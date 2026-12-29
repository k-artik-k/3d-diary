// High-DPI 1024x1408 offscreen CanvasTexture renderer for Palimpsest pages.
// 100% PLAIN UNRULED ancient rag paper — zero lines, zero borders, zero blinking caret!
// Organic hand-drawn antique ink calligraphy ("Meddon" + "La Belle Aurore" fallback to "Noto Serif Telugu")
// with full-buffer reply rendering so the GPU shader grows ink smoothly straight out of the paper fibers!

import * as THREE from 'three';

export const PAGE_W = 1024;
export const PAGE_H = 1408;

const PAD_X = 96;
const TOP_Y = 190;
const MAX_LINE_W = PAGE_W - PAD_X * 2;

// "Meddon" for authentic rough hand-drawn ink texture when writing;
// "La Belle Aurore" for legible organic flowing third-person replies (with Telugu fallback).
const USER_FONT = '48px "Meddon", "La Belle Aurore", "Noto Serif Telugu", Georgia, serif';
const USER_LINE_H = 98;
const REPLY_FONT = '58px "La Belle Aurore", "IM Fell English", "Noto Serif Telugu", Georgia, serif';
const REPLY_LINE_H = 88;
const DATE_FONT = '40px "La Belle Aurore", "IM Fell English", Georgia, serif';

function createCanvas() {
  const c = document.createElement('canvas');
  c.width = PAGE_W;
  c.height = PAGE_H;
  return c;
}

function makeTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

function drawInkLine(ctx, text, x, y, color, { strokeWidth = 0.65, wobbleSeed = 0 } = {}) {
  if (!text) return;
  const words = text.split(/(\s+)/);
  let cursorX = x;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w) continue;
    const width = ctx.measureText(w).width;
    if (/\s+/.test(w)) {
      cursorX += width;
      continue;
    }
    const seed = wobbleSeed + i * 11.3;
    const dy = Math.sin(seed * 0.9) * 1.5;
    const tilt = Math.cos(seed * 1.1) * 0.009;

    ctx.save();
    ctx.translate(cursorX, y + dy);
    ctx.rotate(tilt);
    ctx.fillStyle = color;
    ctx.fillText(w, 0, 0);
    if (strokeWidth > 0) {
      ctx.strokeStyle = color;
      ctx.lineWidth = strokeWidth;
      ctx.strokeText(w, 0, 0);
    }
    ctx.restore();
    cursorX += width;
  }

  ctx.restore();
}

function wrapTextToLines(ctx, text, maxWidth) {
  const paragraphs = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const lines = [];

  for (let p = 0; p < paragraphs.length; p++) {
    const para = paragraphs[p];
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/(\s+)/);
    let line = '';
    for (const part of words) {
      const candidate = line + part;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
      } else {
        if (line.trimEnd()) lines.push(line.trimEnd());
        let rest = part.trimStart();
        while (ctx.measureText(rest).width > maxWidth && rest.length > 1) {
          let i = rest.length - 1;
          while (i > 1 && ctx.measureText(rest.slice(0, i)).width > maxWidth) i--;
          lines.push(rest.slice(0, i));
          rest = rest.slice(i);
        }
        line = rest;
      }
    }
    lines.push(line);
  }
  return lines;
}

function canvasPxToUv(xPx, yPx) {
  return {
    u: Math.max(0.06, Math.min(0.94, xPx / PAGE_W)),
    v: Math.max(0.06, Math.min(0.94, yPx / PAGE_H)),
  };
}

export class PageCanvasRig {
  constructor() {
    this.rightUserCanvas = createCanvas();
    this.rightUserCtx = this.rightUserCanvas.getContext('2d');
    this.rightUserTex = makeTexture(this.rightUserCanvas);

    this.rightReplyCanvas = createCanvas();
    this.rightReplyCtx = this.rightReplyCanvas.getContext('2d');
    this.rightReplyTex = makeTexture(this.rightReplyCanvas);

    this.leftCanvas = createCanvas();
    this.leftCtx = this.leftCanvas.getContext('2d');
    this.leftTex = makeTexture(this.leftCanvas);

    this.userCursorUv = { u: 0.12, v: 0.18 };

    this.clearLeft();
    this.clearRightUser();
    this.clearRightReply();
  }

  clearRightUser() {
    this.rightUserCtx.clearRect(0, 0, PAGE_W, PAGE_H);
    this.rightUserTex.needsUpdate = true;
    this.userCursorUv = canvasPxToUv(PAD_X, TOP_Y + 56);
  }

  clearRightReply() {
    this.rightReplyCtx.clearRect(0, 0, PAGE_W, PAGE_H);
    this.rightReplyTex.needsUpdate = true;
  }

  clearLeft() {
    this.leftCtx.clearRect(0, 0, PAGE_W, PAGE_H);
    this.leftTex.needsUpdate = true;
  }

  renderLeftPage() {
    // 100% pure empty antique paper — never any text on the left page.
    this.leftCtx.clearRect(0, 0, PAGE_W, PAGE_H);
    this.leftTex.needsUpdate = true;
  }

  renderUserTyping(text) {
    const ctx = this.rightUserCtx;
    ctx.clearRect(0, 0, PAGE_W, PAGE_H);

    // Pure blank page — no placeholder clutter, no blinking caret!
    if (!text) {
      this.userCursorUv = canvasPxToUv(PAD_X, TOP_Y + 56);
      this.rightUserTex.needsUpdate = true;
      return this.userCursorUv;
    }

    ctx.textAlign = 'left';
    ctx.font = USER_FONT;
    const lines = wrapTextToLines(ctx, text, MAX_LINE_W).slice(0, 10);

    let y = TOP_Y + 62;
    let lastX = PAD_X;
    let lastY = y;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      drawInkLine(ctx, line, PAD_X, y, '#231409', { strokeWidth: 0.72, wobbleSeed: i * 5.2 });
      lastX = PAD_X + ctx.measureText(line).width;
      lastY = y;
      y += USER_LINE_H;
    }

    this.userCursorUv = canvasPxToUv(lastX + 4, lastY - 14);
    this.rightUserTex.needsUpdate = true;
    return this.userCursorUv;
  }

  /**
   * Renders the full reply sharply onto the reply buffer;
   * the GPU shader (`uReplyReveal` 0 -> 1) emerges it smoothly up out of the paper fibers!
   */
  renderFullReply(fullText, headerLabel = '') {
    const ctx = this.rightReplyCtx;
    ctx.clearRect(0, 0, PAGE_W, PAGE_H);

    if (headerLabel) {
      ctx.font = DATE_FONT;
      ctx.fillStyle = 'rgba(20, 13, 8, 0.56)';
      ctx.textAlign = 'right';
      ctx.fillText(headerLabel, PAGE_W - PAD_X, 134);
    }

    ctx.textAlign = 'left';
    ctx.font = REPLY_FONT;
    const lines = wrapTextToLines(ctx, fullText, MAX_LINE_W).slice(0, 11);

    let y = TOP_Y + 62;
    for (let i = 0; i < lines.length; i++) {
      drawInkLine(ctx, lines[i], PAD_X, y, '#0b0806', { strokeWidth: 0.85, wobbleSeed: 100 + i * 7.1 });
      y += REPLY_LINE_H;
    }

    this.rightReplyTex.needsUpdate = true;
    return { charCount: Array.from(lines.join('\n')).length };
  }

  dispose() {
    this.rightUserTex.dispose();
    this.rightReplyTex.dispose();
    this.leftTex.dispose();
  }
}
