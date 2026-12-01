// Turn a customer's file (PNG / JPG / WebP / GIF / AVIF / SVG / PDF) into a canvas at preview size.
import { GfxError, MAX_FILE } from './common.js';
import { getImage } from './store.js';

let MAX_TEX = 2048;                                              // longest side of the preview canvas, limited by the GPU
export function setMaxTexture(gpuMax) { MAX_TEX = Math.min(gpuMax || 2048, 2048); }

const PDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDF_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml', pdf: 'application/pdf' };
const UNSUPPORTED = ['heic', 'heif', 'tif', 'tiff', 'psd', 'ai', 'eps', 'cdr', 'indd'];
const CSS_PX = { px: 1, pt: 4 / 3, in: 96, mm: 96 / 25.4, cm: 96 / 2.54 };   // SVG lengths in CSS pixels

// ── sizes and drawing ────────────────────────────────────
const sizeFor = (w, h, max) => { const s = Math.min(1, max / Math.max(w, h)); return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }; };
const sizeForAspect = (aspect, max) => (aspect >= 1 ? { w: max, h: Math.max(1, Math.round(max / aspect)) } : { w: Math.max(1, Math.round(max * aspect)), h: max });
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const parseLen = (v) => {
  if (!v) return 0;
  const m = /^\s*([\d.]+)\s*(px|pt|in|mm|cm)?\s*$/i.exec(v);
  return m ? parseFloat(m[1]) * (CSS_PX[(m[2] || 'px').toLowerCase()] || 1) : 0;
};
const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** Shrink by halves, then one last pass: sharp, no aliasing. */
function drawScaled(src, sw, sh, tw, th) {
  let cur = src, cw = sw, ch = sh;
  while (cw / 2 >= tw && ch / 2 >= th) {
    const nw = Math.ceil(cw / 2), nh = Math.ceil(ch / 2), c = newCanvas(nw, nh), x = c.getContext('2d');
    x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
    if (cur !== src) cur.width = 0;
    cur = c; cw = nw; ch = nh;
  }
  const out = newCanvas(tw, th), x = out.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, cw, ch, 0, 0, tw, th);
  if (cur !== src) cur.width = 0;
  return out;
}
const loadImg = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new GfxError('This file could not be read. It may be damaged. Try exporting it again.'));
  img.src = url;
});

// ── one reader per kind of file ──────────────────────────
async function fromRaster(file, say) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url), ow = img.naturalWidth, oh = img.naturalHeight;
    if (!ow || !oh) throw new GfxError('This image has no readable size.');
    const t = sizeFor(ow, oh, MAX_TEX);
    say(t.w < ow ? `Optimizing ${ow} × ${oh} px…` : 'Preparing preview…');
    await nextFrame();
    return { canvas: drawScaled(img, ow, oh, t.w, t.h), kind: 'raster' };
  } finally { URL.revokeObjectURL(url); }
}
async function fromSvg(file, say) {
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml'), svg = doc.documentElement;
  if (doc.querySelector('parsererror') || svg.nodeName.toLowerCase() !== 'svg') throw new GfxError('This SVG could not be read. Export it again as a plain SVG.');
  let w = parseLen(svg.getAttribute('width')), h = parseLen(svg.getAttribute('height'));
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) { if (!w || !h) { w = vb[2]; h = vb[3]; } }
  else if (w && h) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  else throw new GfxError('This SVG has no size. Add a width, height or viewBox and try again.');
  const t = sizeForAspect(w / h, MAX_TEX);
  svg.setAttribute('width', t.w); svg.setAttribute('height', t.h);
  say('Drawing vector at preview size…');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const img = await loadImg(url), canvas = newCanvas(t.w, t.h);
    canvas.getContext('2d').drawImage(img, 0, 0, t.w, t.h);
    return { canvas, kind: 'svg' };
  } finally { URL.revokeObjectURL(url); }
}

let pdfReady = null;                                              // pdf.js loads from a CDN the first time a PDF is used
function loadPdfJs() {
  if (pdfReady) return pdfReady;
  pdfReady = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDF_URL;
    s.onload = () => {
      try {
        const worker = new Blob([`importScripts("${PDF_WORKER_URL}");`], { type: 'text/javascript' });
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(worker);
        resolve();
      } catch (e) { pdfReady = null; reject(e); }
    };
    s.onerror = () => { pdfReady = null; reject(new GfxError('The PDF reader could not load. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return pdfReady;
}
async function renderPdfPage(doc, n) {
  const page = await doc.getPage(n), v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: MAX_TEX / Math.max(v1.width, v1.height) });
  const canvas = newCanvas(Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height)));
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, background: '#ffffff' }).promise;
  return { canvas, kind: 'pdf', pdfDoc: doc, page: n, numPages: doc.numPages };
}
async function fromPdf(file, say) {
  say('Loading PDF reader…'); await loadPdfJs(); say('Reading PDF…');
  let doc;
  try { doc = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise; }
  catch (e) { throw new GfxError(e && e.name === 'PasswordException' ? 'This PDF is password protected. Remove the password and try again.' : 'This PDF could not be read. Export it again and retry.'); }
  say('Drawing page 1 at preview size…');
  return renderPdfPage(doc, 1);
}

// ── public ───────────────────────────────────────────────
/** Read a file into a canvas at preview size. `say(text)` reports progress. */
export async function ingestFile(file, say = () => {}) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (UNSUPPORTED.includes(ext)) throw new GfxError(`.${ext} files can't be opened in a browser. Export the artwork as PDF, PNG or SVG.`);
  const type = file.type || MIME[ext] || '';
  if (file.size > MAX_FILE) throw new GfxError(`This file is ${(file.size / 1048576).toFixed(0)} MB. The limit is 40 MB. Export a smaller version and try again.`);
  let res;
  if (type === 'application/pdf') res = await fromPdf(file, say);
  else if (type === 'image/svg+xml') res = await fromSvg(file, say);
  else if (/^image\/(png|jpeg|webp|gif|avif)$/.test(type)) res = await fromRaster(file, say);
  else throw new GfxError('Use a PNG, JPG, WebP, SVG or PDF file.');
  res.name = file.name; res.bytes = file.size;
  return res;
}
/** Another page of a PDF already in memory. */
export async function ingestPdfPage(imgId, page) {
  const im = getImage(imgId);
  if (!im || !im.pdf) return null;
  const res = await renderPdfPage(im.pdf.doc, page);
  res.name = im.name;
  return res;
}
