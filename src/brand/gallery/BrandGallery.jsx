// Dev-only preview of the brand templates:  /?brandgallery=1
//   "Booth"      every sample brand dressed on the same booth (the real planner: scenes, levels, hero rules)
//   "Templates"  every recipe on every sample brand, side by side
// Add your own brand with the JSON box (the same JSON the Brand flow takes). Nothing here touches the real app.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SAMPLES, buildSample, REAL_BACKDROP_JSON } from './samples.js';
import { renderDesign, renderRecipe, RECIPES, TUNE } from '../templates/index.js';
import { parseBrand, loadBrandImages } from '../brand.js';
import fixtures from './fixtures.json';

const KIND_ORDER = ['wall', 'tower', 'header', 'counter', 'side', 'pole', 'canopy'];
// one job at a time: canvases are heavy and this keeps the page responsive
let chain = Promise.resolve();
const queue = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
const sleep = () => new Promise((r) => setTimeout(r, 0));

function CanvasBox({ canvas, h, title }) {
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; if (!el) return; el.innerHTML = ''; if (canvas) { const c = canvas; c.style.height = `${h}px`; c.style.width = `${(h * c.width) / c.height}px`; c.style.display = 'block'; el.appendChild(c); } }, [canvas, h]);
  return <div ref={ref} title={title} style={{ boxShadow: '0 1px 6px rgba(0,0,0,.25)', background: '#ddd', flex: 'none', width: 'fit-content' }} />;
}
const swatch = (c) => <span key={c} style={{ display: 'inline-block', width: 14, height: 14, background: c, border: '1px solid #0003', marginRight: 3, verticalAlign: -2 }} />;

function BoothRow({ sample, preset, style, salt }) {
  const [res, setRes] = useState(null);
  useEffect(() => {
    let dead = false; setRes(null);
    queue(async () => {
      await sleep(); const { brand, assets } = sample.data;
      const surfaces = fixtures[preset].map((s) => ({ ...s }));
      const r = await renderDesign({ surfaces, brand, assets, style, salt });
      if (!dead) setRes(r);
    });
    return () => { dead = true; };
  }, [sample, preset, style, salt]);
  const pal = res?.palette;
  return (
    <section style={{ margin: '18px 0 26px' }}>
      <h3 style={{ margin: '0 0 2px' }}>{sample.label}</h3>
      <div style={{ font: '12px Figtree, sans-serif', color: '#555', marginBottom: 6 }}>
        {sample.tests}{pal ? <> · look: <b>{pal.ch}</b> · {swatch(pal.g1)}{swatch(pal.g2)}{swatch(pal.accent)}</> : null}
        {res?.notes?.length ? <div style={{ color: '#a15c00' }}>{res.notes.join(' ')}</div> : null}
      </div>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        {!res ? <i>rendering…</i> : res.plan.map((p, i) => {
          const cv = res.slices ? joinCanvas(res, p) : null;
          return (
            <figure key={i} style={{ margin: 0, font: '11px Figtree, sans-serif' }}>
              <CanvasBox canvas={cv} h={Math.min(250, Math.max(70, p.h * 100))} title={p.keys.join(', ')} />
              <figcaption style={{ marginTop: 3, maxWidth: 190 }}><b>{p.kind}{p.mainScene ? ' ★' : ''}</b> · {p.recipe}<br />{p.level}{p.heroMode ? ` · hero ${p.heroMode}` : ''}{p.keys.length > 1 ? ` · ${p.keys.length} panels` : ''}</figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}
// the panels of one object side by side, in their wall order (a scene shows as it will look on the booth)
function joinCanvas(res, p) {
  const list = p.keys.map((k) => ({ k, cv: res.slices.get(k) })).filter((x) => x.cv);
  if (!list.length) return null;
  if (list.length === 1) return copyCanvas(list[0].cv);
  const order = p.order || list; const H = Math.max(...list.map((x) => x.cv.height)), W = list.reduce((a, x) => a + x.cv.width, 0), out = document.createElement('canvas'); out.width = W; out.height = H;
  const x = out.getContext('2d'); let px = 0; for (const it of order) { x.drawImage(it.cv, px, H - it.cv.height); px += it.cv.width; } return out;
}
const copyCanvas = (cv) => { const o = document.createElement('canvas'); o.width = cv.width; o.height = cv.height; o.getContext('2d').drawImage(cv, 0, 0); return o; };

function TemplateCell({ recipe, sample, salt }) {
  const [r, setR] = useState(null);
  useEffect(() => {
    let dead = false;
    queue(async () => { await sleep(); const [w, h] = recipe.size; const out = await renderRecipe(recipe.id, { brand: sample.data.brand, assets: sample.data.assets, w, h, main: recipe.kind === 'wall', salt }); if (!dead) setR(out); });
    return () => { dead = true; };
  }, [recipe, sample, salt]);
  const H = recipe.kind === 'pole' ? 170 : recipe.kind === 'header' ? 70 : recipe.kind === 'tower' ? 190 : 150;
  return (
    <div style={{ flex: 'none', font: '10px Figtree, sans-serif', color: '#666' }}>
      {!r ? '…' : r.canvas ? <CanvasBox canvas={r.canvas} h={H} /> : <div style={{ height: H, width: 110, display: 'grid', placeItems: 'center', background: '#eee', textAlign: 'center', padding: 4 }}>n/a: {r.note}</div>}
      <div>{sample.id}{r?.note && r.canvas ? ` · ${r.note}` : ''}</div>
    </div>
  );
}

export default function BrandGallery() {
  const [samples, setSamples] = useState([]);
  const qp = new URLSearchParams(location.search);
  const [tab, setTab] = useState(qp.get('tab') || 'booth'), [preset, setPreset] = useState('The Peak'), [style, setStyle] = useState('mix'), [salt, setSalt] = useState('');
  const [kind, setKind] = useState(qp.get('kind') || 'wall'), [json, setJson] = useState(''), [msg, setMsg] = useState('');
  useEffect(() => { let dead = false; (async () => { const out = []; for (const s of SAMPLES) out.push({ ...s, data: await buildSample(s) }); 
    // the real Backdrop JSON goes first; whatever fails to load (expired signed link, CORS) is replaced by the stand-in so the sample never comes up empty
    try {
      const p = parseBrand(REAL_BACKDROP_JSON), imgs = await loadBrandImages(p.brand), stand = out.find((s) => s.id === 'backdrop').data.assets;
      const fb = [];
      if (!imgs.logo) fb.push('logo');
      if (!imgs.heroes.length) fb.push('heroes');
      out.unshift({ id: 'backdrop-real', label: 'Backdrop (real JSON)', tests: `Arturo's real brand JSON, no tagline (name as headline), ${imgs.heroes.length} of ${p.brand.heroImages.length} heroes loaded${fb.length ? `; using stand-in ${fb.join(' and ')} because the links did not load (they are signed and expire, or the proxy is unreachable)` : ''}`,
        data: { brand: p.brand, assets: { logo: imgs.logo || stand.logo, heroes: imgs.heroes.length ? imgs.heroes : stand.heroes } } });
    } catch (e) { console.warn('[gallery] real Backdrop sample failed', e); }
    if (!dead) setSamples(out); })(); return () => { dead = true; }; }, []);
  const addCustom = async () => {
    const p = parseBrand(json); if (p.error) { setMsg(p.error); return; }
    setMsg('Loading images…'); const imgs = await loadBrandImages(p.brand);
    setMsg([...p.notices, ...imgs.fails].join(' ') || 'Added.');
    setSamples((cur) => [{ id: `custom${cur.length}`, label: `Custom: ${p.brand.companyName || 'your brand'}`, tests: 'Your pasted JSON', data: { brand: p.brand, assets: { logo: imgs.logo, heroes: imgs.heroes } } }, ...cur.filter(Boolean)]);
  };
  const byKind = useMemo(() => KIND_ORDER.map((k) => [k, RECIPES.filter((r) => r.kind === k)]), []);
  const btn = (on) => ({ padding: '5px 12px', border: '1px solid #bbb', background: on ? '#222' : '#fff', color: on ? '#fff' : '#222', cursor: 'pointer', borderRadius: 6, font: '13px Figtree, sans-serif' });
  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'auto', font: '14px Figtree, sans-serif', padding: '16px 22px', background: '#f4f4f2', color: '#111' }}>
      <h2 style={{ margin: '0 0 8px' }}>Brand templates gallery <small style={{ fontWeight: 400, color: '#777' }}>(dev preview)</small></h2>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <button style={btn(tab === 'booth')} onClick={() => setTab('booth')}>Booth</button>
        <button style={btn(tab === 'templates')} onClick={() => setTab('templates')}>Templates</button>
        <span style={{ marginLeft: 12 }}>variation seed:</span>
        {['', 'b', 'c', 'd'].map((s) => <button key={s} style={btn(salt === s)} onClick={() => setSalt(s)}>{s || 'a'}</button>)}
        {tab === 'booth' ? <>
          <span style={{ marginLeft: 12 }}>booth:</span>
          <select value={preset} onChange={(e) => setPreset(e.target.value)}>{Object.keys(fixtures).map((k) => <option key={k}>{k}</option>)}</select>
          <span>style:</span>
          <select value={style} onChange={(e) => setStyle(e.target.value)}><option value="mix">Mix</option><option value="logo">Logo on color (no photos)</option><option value="photos">Photos</option></select>
        </> : <>
          <span style={{ marginLeft: 12 }}>surface:</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>{KIND_ORDER.map((k) => <option key={k}>{k}</option>)}</select>
        </>}
      </div>
      <details style={{ marginBottom: 12 }}>
        <summary style={{ cursor: 'pointer' }}>Add brand JSON</summary>
        <textarea value={json} onChange={(e) => setJson(e.target.value)} rows={7} style={{ width: 'min(720px,100%)', display: 'block', font: '12px monospace' }} placeholder='{ "logo": "https://…", "primaryColor": "#…", … }' />
        <button style={btn(false)} onClick={addCustom}>Add to gallery</button> <span style={{ color: '#a15c00' }}>{msg}</span>
      </details>
      {!samples.length ? <i>Loading samples…</i> : tab === 'booth'
        ? samples.map((s) => <BoothRow key={`${s.id}${preset}${style}${salt}`} sample={s} preset={preset} style={style} salt={salt} />)
        : <div style={{ overflowX: 'auto' }}>
          {byKind.filter(([k]) => k === kind).map(([k, list]) => list.map((r) => (
            <section key={r.id} style={{ margin: '0 0 22px' }}>
              <h4 style={{ margin: '0 0 4px' }}>{r.id} <small style={{ fontWeight: 400, color: '#666' }}>{r.need} · {r.label}</small></h4>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>{samples.map((s) => <TemplateCell key={s.id + salt} recipe={r} sample={s} salt={salt} />)}</div>
            </section>
          )))}
        </div>}
    </div>
  );
}
