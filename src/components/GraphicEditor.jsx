import React, { useState, useEffect, useRef, useCallback } from 'react';
import styles from './GraphicEditor.module.css';
import {
  ingestFile, ingestPdfPage, registerImage, getImage, onImagesChanged,
  opEnsureSet, opAssignImage, opUpdate, opRefit, opRotate, opClearImage, faceKey, splitKey, GfxError, ALL_FACES, FACE_LABEL, baseFace,
} from '../three/graphics/index.js';

const IN = 0.0254;
const Chevron = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmtFtIn = (m) => {
  const inches = m / IN, ft = Math.floor(inches / 12 + 1e-6), r = inches - ft * 12;
  return `${ft} ft ${r.toFixed(1).replace(/\.0$/, '')} in`;
};

// Sidebar editor for the graphic on the panels (opens from the panel's radial menu, "Graphic").
// Everything it changes lives on the scene items (item.gfx), so undo, autosave and presets just work.
export default function GraphicEditor({ engRef, items, edit, msg, onSelectKey, onRemovePanel, onChange, onCommit, onApply, onDone }) {
  const gfx = engRef.current.gfx;
  const [graph, setGraph] = useState(() => gfx.graph());
  const [, bump] = useState(0);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [toast, setToast] = useState({ text: '', on: false });
  const [hoverKey, setHoverKey] = useState(null);       // the numbered panel under the pointer in the unrolled view (shows an ×)
  const stripRef = useRef(null), thumbRef = useRef(null), dragRef = useRef(null);

  useEffect(() => gfx.subscribe(setGraph), [gfx]);
  useEffect(() => onImagesChanged(() => bump((n) => n + 1)), []);

  const { uid, face } = splitKey(edit.key);
  const set = graph.setOfKey.get(edit.key) || null;
  const img = set && set.g.img ? getImage(set.g.img) : null;
  const present = [...graph.geo.keys()].map(splitKey).filter((q) => q.uid === uid).map((q) => q.face);
  const faceList = ALL_FACES.filter((b) => present.some((f) => baseFace(f) === b));     // one tab per direction; a wall of several panels is picked on the 3D badges
  const hasOther = faceList.length > 1;

  // an undo can remove the empty set we were editing: make it again
  useEffect(() => { if (!set && graph.geo.has(edit.key)) onChange((prev) => opEnsureSet(graph, prev, edit.key)); }, [set, graph, edit.key, onChange]);

  // messages from the 3D badges
  useEffect(() => {
    if (!msg) return undefined;
    setToast({ text: msg.text, on: true });
    const t = setTimeout(() => setToast((s) => ({ ...s, on: false })), 2800);
    return () => clearTimeout(t);
  }, [msg]);

  // graphics on the side being looked at
  const activeN = graph.geo.get(edit.key)?.n;
  const sideSets = activeN ? graph.sets.filter((s) => graph.geo.get(s.keys[0]).n.dot(activeN) > 0.2) : [];
  const setNo = (s) => sideSets.indexOf(s) + 1;

  const blocked = set ? set.keys.filter((k) => !graph.geo.get(k).hasFabric) : [];
  const blockedOff = blocked.filter((k) => graph.geo.get(k).canTurnOn);      // back panel exists but is off
  const blockedNone = blocked.filter((k) => !graph.geo.get(k).canTurnOn);    // model has no fabric on this side (e.g. door leaf)
  // the back-panel toggle is named differently per model ('toggle_back_panel', 'toggle_back_panel.007'…): use the model's own names
  const turnOnBack = () => {
    const eng = engRef.current;
    blockedOff.forEach((k) => {
      const uid = splitKey(k).uid, c = eng.itemGroup.children.find((x) => x.userData.uid === uid);
      (c?.userData.toggleMeshes || []).filter((t) => /back_panel/i.test(t.name)).forEach((t) => eng.toggleMeshVisibility(uid, t.name, true));
    });
  };
  const nums = (arr) => arr.map((k) => set.keys.indexOf(k) + 1).join(', ');

  // ── actions ──
  const place = useCallback(async (res) => {
    const id = await registerImage(res);
    onApply((prev) => opAssignImage(graph, prev, set, id));
  }, [graph, set, onApply]);
  const handleFile = useCallback(async (file) => {
    if (!set) return;
    setError('');
    try { setBusy('Reading file…'); await place(await ingestFile(file, setBusy)); }
    catch (e) { setError(e instanceof GfxError ? e.message : 'Something went wrong while opening this file. Try another export.'); if (!(e instanceof GfxError)) console.error(e); }
    finally { setBusy(null); }
  }, [set, place]);
  const patch = (p) => set && onChange((prev) => opUpdate(prev, set, p));
  const commit = () => onCommit();
  const changePage = async (e) => {
    try { setBusy(`Drawing page ${e.target.value}…`); const res = await ingestPdfPage(set.g.img, +e.target.value); if (res) await place(res); }
    catch (err) { setError('This page could not be drawn.'); console.error(err); }
    finally { setBusy(null); }
  };

  // ── unrolled view ──
  const draw = useCallback(() => {
    const cv = stripRef.current; if (!cv || !set) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), cw = cv.clientWidth, ch = cv.clientHeight;
    if (!cw || !ch) return;
    if (cv.width !== Math.round(cw * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, cw, ch);
    c.fillStyle = '#f4f2ec'; c.fillRect(0, 0, cw, ch);
    const pad = 16, top = 24, k = Math.min((cw - 2 * pad) / set.stripW, (ch - pad - top) / set.h);
    const x0 = (cw - set.stripW * k) / 2, y0 = top + ((ch - pad - top) - set.h * k) / 2;
    const mx = (s) => x0 + s * k, my = (y) => y0 + (set.top - y) * k;
    const g = set.g, w = g.bw * g.scale, h = g.bh * g.scale, cy = g.oy + set.bot + set.h / 2;
    const drawImg = (x, y, w, h) => {                  // the image, turned by the set's quarter turns
      const r = g.rot || 0; if (!r) { c.drawImage(img.canvas, x, y, w, h); return; }
      c.save(); c.translate(x + w / 2, y + h / 2); c.rotate(r * Math.PI / 2);
      c.drawImage(img.canvas, r % 2 ? -h / 2 : -w / 2, r % 2 ? -w / 2 : -h / 2, r % 2 ? h : w, r % 2 ? w : h); c.restore();
    };
    const ir = img ? { x: mx(g.cx - w / 2), y: my(cy + h / 2), w: w * k, h: h * k } : null;
    if (img) { c.globalAlpha = 0.28; drawImg(ir.x, ir.y, ir.w, ir.h); c.globalAlpha = 1; }
    const badges = [];
    set.keys.forEach((key, i) => {
      const geo = graph.geo.get(key), x = mx(set.s0.get(key)), y = my(geo.top), tw = geo.w * k, th = Math.max(geo.top - (!geo.down && geo.bot < 0.1 ? 0 : geo.bot), 0.05) * k;
      c.save(); c.beginPath(); c.rect(x, y, tw, th); c.clip();
      c.fillStyle = '#fbfaf7'; c.fillRect(x, y, tw, th);
      if (!geo.hasFabric) {
        c.strokeStyle = 'rgba(154,91,0,.35)'; c.lineWidth = 1.2;
        for (let d = -th; d < tw + th; d += 9) { c.beginPath(); c.moveTo(x + d, y + th); c.lineTo(x + d + th, y); c.stroke(); }
      } else if (img) drawImg(ir.x, ir.y, ir.w, ir.h);
      c.restore();
      c.strokeStyle = '#b9b2a2'; c.lineWidth = 1; c.strokeRect(x + 0.5, y + 0.5, tw - 1, th - 1);
      const bx = x + tw / 2, by = y + 15;
      c.fillStyle = geo.hasFabric ? '#b48b31' : '#9a5b00'; c.beginPath(); c.arc(bx, by, 10, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#fff'; c.font = '700 12px Figtree,system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const removable = set.keys.length > 1 && key === hoverKey;      // the last panel cannot leave, so it never shows the ×
      if (removable) { c.font = '700 17px Figtree,system-ui,sans-serif'; c.fillText('×', bx, by + 0.5); } else c.fillText(String(i + 1), bx, by + 0.5);
      badges.push({ key, x: bx, y: by });
      const nx = set.keys[i + 1];
      if (nx && !set.par.has(nx) && !set.par.has(key) && geo.r.dot(graph.geo.get(nx).r) < 0.99) {
        const cx = x + tw;
        c.save(); c.setLineDash([4, 4]); c.strokeStyle = '#b48b31'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx, y0 - 4); c.lineTo(cx, y0 + set.h * k + 4); c.stroke(); c.restore();
        c.fillStyle = '#7a5a14'; c.font = '600 10px Figtree,system-ui,sans-serif'; c.textBaseline = 'alphabetic'; c.fillText('corner', cx, y0 - 8);
      }
    });
    if (img) {
      c.strokeStyle = '#b48b31'; c.lineWidth = 1.5; c.setLineDash([6, 4]); c.strokeRect(ir.x, ir.y, ir.w, ir.h); c.setLineDash([]);
      for (const [hx, hy] of [[ir.x, ir.y], [ir.x + ir.w, ir.y], [ir.x + ir.w, ir.y + ir.h], [ir.x, ir.y + ir.h]]) {
        c.fillStyle = '#fff'; c.strokeStyle = '#b48b31'; c.lineWidth = 2; c.beginPath(); c.arc(hx, hy, 6, 0, Math.PI * 2); c.fill(); c.stroke();
      }
    } else { c.fillStyle = '#8b8678'; c.font = '12px Figtree,system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(set.keys.every((q) => !graph.geo.get(q).hasFabric) ? 'Nothing can be shown on this side' : 'No image on this graphic yet', cw / 2, ch - 10); }
    dragRef.current = dragRef.current || {};
    dragRef.current.geom = { k, x0, y0, ir, cx: mx(g.cx), cy: my(cy), badges };
  }, [set, graph, img, hoverKey]);
  useEffect(() => { draw(); }, [draw]);
  useEffect(() => { const cv = stripRef.current; if (!cv) return undefined; const ro = new ResizeObserver(draw); ro.observe(cv); return () => ro.disconnect(); }, [draw]);

  const pt = (e) => { const r = stripRef.current.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const hit = (p) => {
    const gm = dragRef.current && dragRef.current.geom; if (!gm || !gm.ir || !img) return null;
    const { x, y, w, h } = gm.ir, hs = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    for (let i = 0; i < 4; i++) if (Math.hypot(p.x - hs[i][0], p.y - hs[i][1]) < 11) return { type: 'scale', i };
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h ? { type: 'move' } : null;
  };
  const badgeAt = (p) => {                                    // a numbered panel that can be taken out of the graphic
    const gm = dragRef.current && dragRef.current.geom; if (!gm || !set || set.keys.length < 2) return null;
    const b = (gm.badges || []).find((q) => Math.hypot(p.x - q.x, p.y - q.y) <= 11);
    return b ? b.key : null;
  };
  const onDown = (e) => {
    const p = pt(e), bk = badgeAt(p);
    if (bk) { e.preventDefault(); setHoverKey(null); onRemovePanel && onRemovePanel(bk); return; }
    const h = hit(p); if (!h || !set) return;
    e.preventDefault(); stripRef.current.setPointerCapture(e.pointerId);
    const gm = dragRef.current.geom, g = set.g;
    dragRef.current.drag = { type: h.type, p0: p, cx: g.cx, oy: g.oy, sc: g.scale, k: gm.k, cxp: gm.cx, cyp: gm.cy, d0: Math.max(4, Math.hypot(p.x - gm.cx, p.y - gm.cy)) };
  };
  const onMove = (e) => {
    const d = dragRef.current && dragRef.current.drag, p = pt(e);
    if (!d) { const bk = badgeAt(p); if (bk !== hoverKey) setHoverKey(bk); if (bk) { stripRef.current.style.cursor = 'pointer'; return; } const h = hit(p); stripRef.current.style.cursor = !h ? 'default' : h.type === 'move' ? 'move' : (h.i % 2 ? 'nesw-resize' : 'nwse-resize'); return; }
    if (d.type === 'move') patch({ cx: d.cx + (p.x - d.p0.x) / d.k, oy: d.oy - (p.y - d.p0.y) / d.k });
    else patch({ scale: clamp(d.sc * Math.hypot(p.x - d.cxp, p.y - d.cyp) / d.d0, 0.2, 4) });
  };
  const onUp = () => { if (dragRef.current && dragRef.current.drag) { dragRef.current.drag = null; commit(); } };

  // keyboard nudge
  useEffect(() => {
    const onKey = (e) => {
      if (!set || !img || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target && e.target.tagName)) return;
      const s = (e.shiftKey ? 2 : 0.5) * IN, m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
      if (e.key === 'Escape') { onDone(); return; }
      if (!m) return;
      e.preventDefault(); patch({ cx: set.g.cx + m[0], oy: set.g.oy + m[1] }); commit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const cv = thumbRef.current; if (!cv || !img) return;
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
    const s = Math.min(cv.width / img.canvas.width, cv.height / img.canvas.height), w = img.canvas.width * s, h = img.canvas.height * s;
    x.imageSmoothingQuality = 'high'; x.drawImage(img.canvas, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
  }, [img]);

  if (!set) return <div className={styles.root}><header className={styles.head}><button type="button" className={styles.back} onClick={onDone}><Chevron />Back to catalog</button></header></div>;
  const g = set.g, ox = (g.cx - set.stripW / 2) / IN, oy = g.oy / IN;
  const backs = set.keys.map((k, i) => (baseFace(splitKey(k).face) !== baseFace(face) ? i + 1 : 0)).filter(Boolean);
  const all = blocked.length === set.keys.length;
  const pl = (n) => (n > 1 ? 's' : '');
  const offMsg = blockedOff.length === set.keys.length
    ? 'The back panel is off, so the graphic has nowhere to show. Turn it on to see it.'
    : `Panel${pl(blockedOff.length)} ${nums(blockedOff)} ${blockedOff.length > 1 ? 'have' : 'has'} the back panel off, so ${blockedOff.length > 1 ? 'they stay' : 'it stays'} blank.`;
  const noneMsg = blockedNone.length === set.keys.length
    ? 'This model has no fabric here (a door leaf, for example), so the graphic stays blank.'
    : `Panel${pl(blockedNone.length)} ${nums(blockedNone)} ${blockedNone.length > 1 ? 'have' : 'has'} no fabric on this side (for example a door), so ${blockedNone.length > 1 ? 'they stay' : 'it stays'} blank.`;
  const fileInput = (
    <input id="gfx-file" className={styles.fileIn} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml,application/pdf,.png,.jpg,.jpeg,.webp,.gif,.avif,.svg,.pdf"
      onChange={(e) => { const f = e.target.files && e.target.files[0]; if (f) handleFile(f); e.target.value = ''; }} />
  );
  const refit = (fit) => onApply((prev) => opRefit(prev, set, fit));

  return (
    <section className={styles.root} aria-label="Panel graphic">
      <header className={styles.head}>
        <div className={styles.headTop}>
          <button type="button" className={styles.back} onClick={onDone}><Chevron />Back to catalog</button>
          <span className={styles.tag}>Graphic {Math.max(1, setNo(set))}</span>
        </div>
        <div className={styles.headMain}>
          <h1>Panel graphic</h1>
          <p>{set.keys.length} panel{set.keys.length === 1 ? '' : 's'}</p>
        </div>
      </header>

      <div className={styles.scroll}>
        {hasOther && (
          <div className={styles.seg} role="group" aria-label="Side of the module">
            {faceList.map((f) => (
              <button key={f} type="button" aria-pressed={baseFace(face) === f} onClick={() => baseFace(face) !== f && onSelectKey(faceKey(uid, present.find((x) => baseFace(x) === f)), { focus: true })}>{FACE_LABEL[f]}</button>
            ))}
          </div>
        )}
        {backs.length > 0 && <p className={styles.cap}>{`Panel${pl(backs.length)} ${backs.join(', ')} use${backs.length > 1 ? '' : 's'} another side of the module.`}</p>}

        {sideSets.length > 1 && (
          <div className={styles.chips} aria-label="Graphics on this side">
            {sideSets.map((s) => (
              <button key={s.id + s.part} type="button" className={styles.chip} aria-pressed={s === set} onClick={() => onSelectKey(s.keys[0])}>
                Graphic {setNo(s)} <small>· {s.keys.length} panel{s.keys.length === 1 ? '' : 's'}{s.g.img ? '' : ' · empty'}</small>
              </button>
            ))}
          </div>
        )}

        {blocked.length > 0 && (
          <div className={styles.notice} role="status">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 2.8 19.5h18.4L12 3.5z" /><path d="M12 10v4.5M12 17.4v.1" /></svg>
            <div className={styles.noticeBody}>
              <div className={styles.noticeText}>
                <b>{all ? 'No fabric on this side' : 'Some panels stay blank'}</b>
                {blockedOff.length > 0 && <p>{offMsg}</p>}
                {blockedNone.length > 0 && <p>{noneMsg}</p>}
              </div>
              {blockedOff.length > 0 && <button type="button" onClick={turnOnBack}>Turn on back panel</button>}
            </div>
          </div>
        )}

        <div className={styles.sec}>
          <h2 className={styles.h2}>Unrolled view</h2>
          <div className={styles.card}>
            <div className={styles.stripWrap}>
              <canvas ref={stripRef} className={styles.strip} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setHoverKey(null)} aria-label="The graphic laid out flat across the numbered panels" />
              <div className={`${styles.toast} ${toast.on ? styles.on : ''}`} role="status">{toast.text}</div>
            </div>
            <div className={styles.tips}>
              <div><span className={styles.dotPlus}>+</span><span>In the 3D view, click <b>+</b> to add a neighbor panel.</span></div>
              <div><span className={styles.dotNum}>2</span><span>Click a <b>number</b> to take that panel out of the graphic.</span></div>
              {img && <div><span className={styles.dotMove}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /></svg></span><span>Drag the image to move it, drag a corner to resize.</span></div>}
            </div>
          </div>
        </div>

        <div className={`${styles.imgCard} ${over ? styles.over : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) handleFile(f); }}>
          <div className={styles.imgTop}>
            <h2 className={styles.h2}>Image</h2>
            {!img ? (
              <div className={styles.drop}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
                <div className={styles.dropTitle}>Drop your graphic here</div>
                <span>PNG, JPG, WebP, SVG or PDF · up to 40 MB</span>
                {fileInput}
                <label htmlFor="gfx-file" className={styles.upload}>Upload graphic</label>
              </div>
            ) : (
              <div className={styles.file}>
                <canvas ref={thumbRef} className={styles.thumb} width={112} height={88} />
                <div className={styles.fmeta}><div className={styles.fname}>{img.name}</div><div className={styles.fsub}>{({ raster: 'Image', svg: 'SVG', pdf: 'PDF' })[img.kind] || 'Image'}</div></div>
                {fileInput}
                <label htmlFor="gfx-file" className={styles.replace}>Replace</label>
                <button type="button" className={styles.iconBtn} aria-label="Remove graphic" onClick={() => onApply((prev) => opClearImage(prev, set))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg></button>
              </div>
            )}
            {img && img.pdf && img.pdf.numPages > 1 && (
              <div className={styles.page}><label htmlFor="gfx-page">PDF page</label>
                <select id="gfx-page" value={img.pdf.page} onChange={changePage}>{Array.from({ length: img.pdf.numPages }, (_, i) => <option key={i} value={i + 1}>Page {i + 1} of {img.pdf.numPages}</option>)}</select>
              </div>
            )}
            {error && <p className={styles.err} role="alert">{error}</p>}
          </div>

          {img && (
            <div className={styles.adjust}>
              <div className={styles.adjHead}>
                <h2 className={styles.h2}>Adjust</h2>
                <button type="button" className={styles.link} onClick={() => onApply((prev) => opRefit(opUpdate(prev, set, { scale: 1, cx: set.stripW / 2, oy: 0 }), set, 'fill'))}>Reset</button>
              </div>
              <div className={styles.box}>
                <div className={styles.line}><span>Placement</span>
                  <div className={styles.tools}>
                    <button type="button" className={styles.tool} title="Fill the panels (crops the edges)" aria-label="Fill the panels" onClick={() => refit('fill')}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M3 10h18M3 14h18" strokeOpacity=".35" /></svg></button>
                    <button type="button" className={styles.tool} title="Fit the whole image" aria-label="Fit the whole image" onClick={() => refit('fit')}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" strokeOpacity=".45" /><rect x="8" y="8.5" width="8" height="7" rx="1" /></svg></button>
                    <button type="button" className={styles.tool} title="Center the image" aria-label="Center the image" onClick={() => onApply((prev) => opUpdate(prev, set, { cx: set.stripW / 2, oy: 0 }))}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /></svg></button>
                  </div>
                </div>
                <div className={styles.line}><span>Rotation</span>
                  <button type="button" className={`${styles.tool} ${styles.wide}`} onClick={() => onApply((prev) => opRotate(prev, set))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" /></svg>Rotate 90°{g.rot ? ` · now ${g.rot * 90}°` : ''}</button>
                </div>
                <div className={styles.sliders}>
                  <div className={styles.sl}><label htmlFor="gfx-sc">Scale</label><input id="gfx-sc" type="range" min="20" max="400" step="1" value={Math.round(g.scale * 100)} onChange={(e) => { patch({ scale: clamp(+e.target.value / 100, 0.2, 4) }); }} onPointerUp={commit} onKeyUp={commit} /><output>{Math.round(g.scale * 100)}%</output></div>
                  <div className={styles.sl}><label htmlFor="gfx-x">Left / right</label><input id="gfx-x" type="range" min="-160" max="160" step="0.1" value={ox.toFixed(1)} onChange={(e) => patch({ cx: set.stripW / 2 + +e.target.value * IN })} onPointerUp={commit} onKeyUp={commit} /><output>{ox.toFixed(1).replace(/\.0$/, '')} in</output></div>
                  <div className={styles.sl}><label htmlFor="gfx-y">Up / down</label><input id="gfx-y" type="range" min="-100" max="100" step="0.1" value={oy.toFixed(1)} onChange={(e) => patch({ oy: +e.target.value * IN })} onPointerUp={commit} onKeyUp={commit} /><output>{oy.toFixed(1).replace(/\.0$/, '')} in</output></div>
                </div>
              </div>
            </div>
          )}

          {busy && <div className={styles.busy} aria-live="polite"><div className={styles.bar}><i /></div><span>{busy}</span></div>}
        </div>
      </div>
    </section>
  );
}
