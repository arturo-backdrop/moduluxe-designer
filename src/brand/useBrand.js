// State and actions of the "Brand your booth" flow (see brand.js for the template engine).
// The UI lives in components/BrandFlow.jsx (modals, reveal bar) and in the Graphic panel (Brand section).
import { useState, useRef, useCallback, useEffect } from 'react';
import { setRevealStyle } from '../three/graphics/index.js';
import { parseBrand, planBrand, applyPatches, stripBrand, hasBrandGfx, loadBrandImages, loadStoredBrand, saveStoredBrand, SAMPLE_JSON } from './brand.js';

const REVEAL_MS = 1500;      // graphics sweep on, bottom to top, all surfaces at once
const MIN_LOADING_MS = 900;  // the loading screen stays long enough to read

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export default function useBrand({ engRef, sceneItems, setSceneItems, setAndPush }) {
  const stored = useRef(null); if (stored.current === null) stored.current = loadStoredBrand() || false;
  const [step, setStep] = useState(null);              // null | 'ask' | 'paste' | 'loading' | 'reveal' | 'done'
  const [brand, setBrand] = useState(stored.current ? stored.current.brand : null);
  const [style, setStyleState] = useState(stored.current?.style || 'mix');
  const [noLogo, setNoLogoState] = useState(!!stored.current?.noLogo);
  const [raw, setRaw] = useState(stored.current?.raw || '');
  const [error, setError] = useState(null);
  const [notices, setNotices] = useState([]);          // soft problems: shown, never blocking
  const [hint, setHint] = useState(null);
  const [nudge, setNudge] = useState(false);
  const [busy, setBusy] = useState(false);

  const itemsRef = useRef(sceneItems); itemsRef.current = sceneItems;
  const planRef = useRef(null), timers = useRef([]), seenCount = useRef(0), cancelled = useRef(false);
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  const later = (fn, ms) => { timers.current.push(setTimeout(fn, ms)); };
  useEffect(() => () => clearTimers(), []);
  useEffect(() => { saveStoredBrand(brand ? { brand, style, noLogo, raw } : null); }, [brand, style, noLogo, raw]);

  const eng = () => engRef.current;
  const plan = useCallback(async (b, st, nl, replaceAuto = true) => {
    const e = eng(); if (!e?.gfx) return { patches: new Map(), count: 0, notices: ['The 3D view is not ready yet.'] };
    const graph = e.gfx.freshGraph();
    return planBrand({ brand: b, graph, items: itemsRef.current, style: st, noLogo: nl, replaceAuto });
  }, []);

  const start = useCallback(() => {
    if (!itemsRef.current.length) { setHint('Add a preset or a few panels first, then dress them with your brand.'); setTimeout(() => setHint(null), 5000); return; }
    setNudge(false); setError(null); setStep('ask');
  }, []);
  /** After "Start with a preset": a preset is a complete booth, so skip "Is your design finished?" and ask for the brand straight away. */
  const startAfterPreset = useCallback(() => { setNudge(false); setError(null); setStep('paste'); }, []);
  const close = useCallback(() => { setStep(null); setError(null); }, []);
  const askNow = useCallback(() => { setError(null); setStep('paste'); }, []);
  const openPaste = useCallback(() => { setError(null); setStep('paste'); }, []);
  const useSample = useCallback(() => { setRaw(SAMPLE_JSON); setError(null); }, []);

  /** The reveal: loading screen → panels rise one by one → graphics sweep on bottom to top → Replay / Start over. */
  const runReveal = useCallback(async (p, { replay = false } = {}) => {
    const e = eng(); cancelled.current = false;
    setStep('reveal');
    let riseMs = 0;
    try { riseMs = e?.brand?.rise() || 0; } catch (err) { console.warn('rise failed', err); }
    later(() => {
      setRevealStyle({ up: true, ms: REVEAL_MS });
      const upd = (prev) => applyPatches(prev, p.patches);
      if (replay) setSceneItems(upd); else setAndPush(upd);
      seenCount.current = itemsRef.current.length;
    }, riseMs + 80);
    later(() => { setRevealStyle(null); setStep('done'); }, riseMs + 80 + REVEAL_MS + 400);
  }, [setAndPush, setSceneItems]);

  /** Paste → validate → build the cards → reveal. */
  const submit = useCallback(async (text) => {
    const r = parseBrand(text);
    setRaw(text);
    if (r.error) { setError(r.error); setNotices([]); return; }
    setError(null);
    setStep('loading'); setBusy(true);
    const t0 = performance.now();
    const imgs = await loadBrandImages(r.brand);
    for (let i = 0; i < 60 && !(eng()?.gfx?.freshGraph().geo.size); i++) await wait(250);   // a preset's models may still be loading
    const out = await planBrand({ brand: r.brand, graph: eng().gfx.freshGraph(), items: itemsRef.current, style, noLogo, replaceAuto: true, images: imgs });
    const left = MIN_LOADING_MS - (performance.now() - t0); if (left > 0) await wait(left);
    setBusy(false);
    const soft = [...r.notices, ...out.notices.filter((n) => !r.notices.includes(n))];
    setNotices(soft);
    if (!out.count) { setStep('paste'); setError(soft.length ? 'Nothing could be applied.' : 'Nothing could be applied.'); return; }
    setBrand(r.brand); planRef.current = out;
    await runReveal(out);
  }, [style, noLogo, runReveal]);

  const skip = useCallback(() => {
    clearTimers();
    const e = eng(), p = planRef.current;
    try { e?.brand?.finishRise(); } catch (err) { /* nothing to finish */ }
    if (p && !hasBrandGfx(itemsRef.current)) { setRevealStyle({ up: true, ms: 1 }); setAndPush((prev) => applyPatches(prev, p.patches)); seenCount.current = itemsRef.current.length; }
    later(() => setRevealStyle(null), 600);
    setStep('done');
  }, [setAndPush]);

  const replay = useCallback(async () => {
    const p = planRef.current; if (!p) return;
    setSceneItems((prev) => stripBrand(prev));
    await wait(450);
    runReveal(p, { replay: true });
  }, [runReveal, setSceneItems]);

  const startOver = useCallback(() => {
    clearTimers(); setRevealStyle(null);
    setAndPush((prev) => stripBrand(prev));
    planRef.current = null; setError(null); setStep('paste');
  }, [setAndPush]);

  const keep = useCallback(() => setStep(null), []);

  /** Fill the empty surfaces (and refresh the ones Brand made itself); never touches a graphic the user made or edited. */
  const reapply = useCallback(async (over = {}) => {
    if (!brand) return;
    const st = over.style ?? style, nl = over.noLogo ?? noLogo;
    setBusy(true);
    const out = await plan(brand, st, nl, true);
    setBusy(false);
    setNotices(out.notices);
    if (!out.count) return;
    setRevealStyle({ up: true, ms: 1600 });
    setAndPush((prev) => applyPatches(prev, out.patches));
    seenCount.current = itemsRef.current.length;
    setNudge(false);
    later(() => setRevealStyle(null), 2200);
  }, [brand, style, noLogo, plan, setAndPush]);
  const setStyle = useCallback((s) => { setStyleState(s); reapply({ style: s }); }, [reapply]);
  const setNoLogo = useCallback((v) => { setNoLogoState(v); reapply({ noLogo: v }); }, [reapply]);
  const removeBrand = useCallback(() => { setAndPush((prev) => stripBrand(prev)); setNudge(false); }, [setAndPush]);
  const forgetBrand = useCallback(() => { setBrand(null); setRaw(''); setNudge(false); }, []);

  // after a brand is on: a quiet nudge when new panels show up
  const branded = hasBrandGfx(sceneItems);
  useEffect(() => {
    if (!branded || step) { return; }
    if (sceneItems.length > seenCount.current && seenCount.current > 0) setNudge(true);
    else if (sceneItems.length <= seenCount.current) { seenCount.current = sceneItems.length; setNudge(false); }
  }, [sceneItems.length, branded, step]);
  const dismissNudge = useCallback(() => { seenCount.current = itemsRef.current.length; setNudge(false); }, []);

  return {
    step, brand, style, noLogo, raw, setRaw, error, notices, hint, nudge, busy, branded,
    start, startAfterPreset, close, askNow, openPaste, useSample, submit, skip, replay, startOver, keep, reapply, setStyle, setNoLogo, removeBrand, forgetBrand, dismissNudge,
  };
}
