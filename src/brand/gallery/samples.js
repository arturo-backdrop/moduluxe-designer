// Sample brands for the template gallery (dev only). Logos are SVG, heroes are drawn with canvas, so nothing is downloaded.
// Each sample says what it is meant to test. `build()` returns { brand, assets } where assets = { logo, heroes } like loadBrandImages().
import { rngFrom } from '../templates/color.js';

const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res({ img: i, w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res(null); i.src = src; });

const wordmark = (txt, fill, w = 900, h = 260, size = 120, icon = null) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${icon || ''}<text x="${icon ? h + 20 : 0}" y="${h * 0.7}" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="${size}" letter-spacing="2" fill="${fill}">${txt}</text></svg>`;
const badge = (fill, ink, txt) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><circle cx="200" cy="200" r="190" fill="${fill}"/><text x="200" y="245" text-anchor="middle" font-family="Arial,sans-serif" font-weight="900" font-size="150" fill="${ink}">${txt}</text></svg>`;
const stacked = (fill, txt) => `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="520" viewBox="0 0 360 520"><path d="M180 20 L340 300 H20 Z" fill="${fill}"/><text x="180" y="430" text-anchor="middle" font-family="Arial,sans-serif" font-weight="800" font-size="76" fill="${fill}">${txt}</text></svg>`;

/** A calm "photo": returns a canvas. kind: scene | product | portrait | busy | noise | tiny */
export function drawHero(kind, [c1, c2, c3], seedStr = 'x') {
  const rng = rngFrom(seedStr + kind);
  const dims = { scene: [1800, 1100], product: [1700, 1200], portrait: [1000, 1500], busy: [1600, 1000], noise: [1400, 1000], tiny: [420, 280], wide: [2400, 900] }[kind] || [1600, 1000];
  const [w, h] = dims, cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d');
  if (kind === 'scene' || kind === 'wide') {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, c1); g.addColorStop(0.7, c2); g.addColorStop(1, c3); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,255,255,0.85)'; x.beginPath(); x.arc(w * 0.78, h * 0.28, h * 0.1, 0, 7); x.fill();
    for (let i = 0; i < 3; i++) { x.fillStyle = `rgba(0,0,0,${0.18 + i * 0.12})`; x.beginPath(); x.moveTo(0, h); for (let k = 0; k <= 8; k++) x.lineTo((k / 8) * w, h * (0.62 + i * 0.1) - Math.sin(k * 1.3 + i + rng()) * h * 0.07); x.lineTo(w, h); x.fill(); }
  } else if (kind === 'product') {
    const g = x.createRadialGradient(w * 0.7, h * 0.4, 50, w * 0.7, h * 0.5, w * 0.8); g.addColorStop(0, c2); g.addColorStop(1, c1); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(0,0,0,0.25)'; x.beginPath(); x.ellipse(w * 0.72, h * 0.86, w * 0.2, h * 0.04, 0, 0, 7); x.fill();
    x.fillStyle = c3; roundedRect(x, w * 0.56, h * 0.22, w * 0.32, h * 0.62, 60); x.fill(); x.fillStyle = 'rgba(255,255,255,0.28)'; roundedRect(x, w * 0.59, h * 0.26, w * 0.06, h * 0.54, 30); x.fill();
  } else if (kind === 'portrait') {
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, c3); g.addColorStop(1, c1); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = c2; x.beginPath(); x.arc(w * 0.5, h * 0.4, w * 0.28, 0, 7); x.fill(); x.fillStyle = 'rgba(0,0,0,0.3)'; roundedRect(x, w * 0.2, h * 0.62, w * 0.6, h * 0.5, 200); x.fill();
  } else if (kind === 'busy') {
    x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) { x.fillStyle = `hsl(${rng() * 360},70%,${30 + rng() * 40}%)`; x.fillRect(rng() * w, rng() * h, 10 + rng() * 120, 6 + rng() * 40); }
    x.fillStyle = '#111'; x.font = '700 22px Arial'; for (let i = 0; i < 60; i++) x.fillText('LOREM IPSUM DOLOR SIT AMET 20% OFF', rng() * w * 0.8, 20 + i * 16);
  } else if (kind === 'noise') {
    const im = x.createImageData(w, h); for (let i = 0; i < im.data.length; i += 4) { const v = rng() * 255; im.data[i] = v; im.data[i + 1] = v * 0.9; im.data[i + 2] = v * 0.8; im.data[i + 3] = 255; } x.putImageData(im, 0, 0);
  } else { const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, c1); g.addColorStop(1, c2); x.fillStyle = g; x.fillRect(0, 0, w, h); }
  return { img: cv, w, h };
}
function roundedRect(x, px, py, w, h, r) { x.beginPath(); x.moveTo(px + r, py); x.arcTo(px + w, py, px + w, py + h, r); x.arcTo(px + w, py + h, px, py + h, r); x.arcTo(px, py + h, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath(); }

const S = (id, label, tests, brand, logoSvg, heroSpec) => ({ id, label, tests, brand, logoSvg, heroSpec });
export const SAMPLES = [
  S('backdrop', 'Backdrop (stand-in heroes)', 'Gold + white, wordmark. Real heroes: use "Add brand JSON" above', { primaryColor: '#b28b33', secondaryColor: '#ffffff', companyName: 'Backdrop', tagLine: 'Exhibits that move people' },
    wordmark('BACKDROP', '#ffffff', 980, 240, 130), [['scene', ['#6d5420', '#d9b45e', '#3b2c0e']], ['product', ['#efe6d2', '#ffffff', '#b28b33']], ['portrait', ['#3b2c0e', '#d9b45e', '#6d5420']], ['wide', ['#a8895a', '#f0dfb4', '#4b3a16']]]),
  S('northwind', 'Northwind (standard, dark blue)', 'Dark primary, light logo, tagline, 2 heroes', { primaryColor: '#0B3C5D', secondaryColor: '#F2A900', companyName: 'Northwind Labs', tagLine: 'Better booths, faster' },
    wordmark('NORTHWIND', '#ffffff', 1300, 240, 124, '<circle cx="120" cy="120" r="90" fill="#F2A900"/>'), [['scene', ['#0B3C5D', '#6fb1d6', '#F2A900']], ['product', ['#cfe3ef', '#ffffff', '#0B3C5D']]]),
  S('nocturne', 'Nocturne (near black)', 'Black primary + neon, light logo, no heroes', { primaryColor: '#0d0d10', secondaryColor: '#39ff88', companyName: 'Nocturne Audio', tagLine: 'Hear the dark' },
    wordmark('NOCTURNE', '#39ff88', 940, 240, 130), []),
  S('sunrise', 'Sunrise (light, dark logo)', 'Light primary with a dark logo + 1 hero', { primaryColor: '#fff1d6', secondaryColor: '#ff7a1a', companyName: 'Sunrise Foods', tagLine: 'Start the day bright' },
    wordmark('Sunrise', '#3a2410', 800, 240, 150), [['scene', ['#ffd58a', '#ff9a4d', '#c4491b']]]),
  S('candy', 'Candy Pop (playful)', 'Saturated pink + yellow, playful shapes', { primaryColor: '#ff2e93', secondaryColor: '#ffd400', companyName: 'Candy Pop', tagLine: 'Taste the fun' },
    wordmark('CANDYPOP', '#ffffff', 960, 240, 128), [['product', ['#ff8fc3', '#ffe14d', '#ff2e93']], ['portrait', ['#ffd400', '#ff2e93', '#7a1fff']]]),
  S('terra', 'Terra Goods (name only)', 'Earth tones, NO tagline (name as headline), 3 heroes', { primaryColor: '#6b4f3a', secondaryColor: '#e9dcc3', companyName: 'Terra Goods', tagLine: null },
    wordmark('Terra Goods', '#f5ead4', 1000, 240, 124), [['scene', ['#c9b18c', '#8d6a4b', '#3f2d1f']], ['product', ['#e9dcc3', '#fff7e6', '#6b4f3a']], ['wide', ['#b79b78', '#e9dcc3', '#4a3727']]]),
  S('glacier', 'Glacier (no heroes, light)', 'Pale blue primary, navy secondary, tagline, logo + colors + headline only', { primaryColor: '#dff0ff', secondaryColor: '#0a2a5e', companyName: 'Glacier Health', tagLine: 'Care that feels calm' },
    badge('#0a2a5e', '#dff0ff', 'G'), []),
  S('monolith', 'Monolith (logo + one color only)', 'Level 0: only a logo and a primary color', { primaryColor: '#2d6a4f', secondaryColor: null, companyName: null, tagLine: null },
    badge('#ffffff', '#2d6a4f', 'M'), []),
  S('tallmark', 'Tall Mark (vertical logo)', 'Vertical logo (icon over text), teal', { primaryColor: '#0f766e', secondaryColor: '#fde68a', companyName: 'Peak Gear', tagLine: 'Built for the climb' },
    stacked('#fde68a', 'PEAK'), [['scene', ['#0f766e', '#99f6e4', '#134e4a']]]),
  S('longname', 'Long Name Co. (very wide logo)', 'Very wide logo (6:1), long tagline, purple', { primaryColor: '#5b21b6', secondaryColor: '#f0abfc', companyName: 'International Federation of Creative Studios', tagLine: 'Where ideas become experiences people remember' },
    wordmark('INTERNATIONAL FEDERATION', '#ffffff', 1900, 260, 140), [['product', ['#c4b5fd', '#ffffff', '#5b21b6']]]),
  S('busy', 'Busy Photos (heroes get skipped)', 'Heroes that are too busy / noisy / tiny: must fall back without blanks', { primaryColor: '#c2410c', secondaryColor: '#fed7aa', companyName: 'Market Square', tagLine: 'Everything under one roof' },
    wordmark('MARKET SQUARE', '#ffffff', 1000, 240, 112), [['busy', ['#000', '#000', '#000']], ['noise', ['#000', '#000', '#000']], ['tiny', ['#c2410c', '#fed7aa', '#000']]]),
  S('clash', 'Clash (logo same color as primary)', 'Red logo on a red primary: the ground must adapt', { primaryColor: '#d62828', secondaryColor: '#003049', companyName: 'Redline', tagLine: 'Go faster' },
    wordmark('REDLINE', '#d62828', 800, 240, 150), [['scene', ['#f77f00', '#d62828', '#003049']]]),
];

/** Build brand + loaded assets for a sample. */
export async function buildSample(s) {
  const logo = await loadImg(svgUrl(s.logoSvg));
  const heroes = s.heroSpec.map(([k, cols]) => drawHero(k, cols, s.id));
  return { brand: { logo: 'sample', heroImages: heroes.map((_, i) => `sample:${i}`), ...s.brand }, assets: { logo, heroes } };
}

/**
 * The real Backdrop brand JSON (from Arturo, 2026-12-21). The image links go through the brand proxy and are signed with an expiry:
 * when one stops loading, the gallery keeps the sample and falls back to the stand-in logo / heroes for what failed (and says so).
 */
export const REAL_BACKDROP_JSON = `{
  "logo": "https://brand-poc-test.arturo-m.workers.dev/img?v=3&exp=1798481065&sig=156f6c9086aa5c0ea58759dba6733dee&u=https%3A%2F%2Fbackdrop.com%2Fcdn%2Fshop%2Ffiles%2Fbackdrop-logo-on-white-2.png%3Fv%3D1775001981",
  "primaryColor": "#b28b33",
  "secondaryColor": "#ffffff",
  "companyName": "Backdrop",
  "tagLine": null,
  "heroImages": [
    "https://brand-poc-test.arturo-m.workers.dev/img?v=3&exp=1798481065&sig=3c5a3cfd2ef26ff745f7c7b16b6cf21d&u=https%3A%2F%2Fbackdrop.com%2Fcdn%2Fshop%2Ffiles%2Ftop-backdrops-homepage.png%3Fv%3D1769802590",
    "https://brand-poc-test.arturo-m.workers.dev/img?v=3&exp=1798481065&sig=02d2de98f94f1a770bd97971692a5575&u=https%3A%2F%2Fbackdrop.com%2Fcdn%2Fshop%2Ffiles%2Fprivate-events.png%3Fv%3D1770140995",
    "https://brand-poc-test.arturo-m.workers.dev/img?v=3&exp=1798481065&sig=686596920a250bdd1154a41958fc47f3&u=https%3A%2F%2Fbackdrop.com%2Fcdn%2Fshop%2Ffiles%2Fcustom-rentals-homepage.png%3Fv%3D1769802591",
    "https://brand-poc-test.arturo-m.workers.dev/img?v=3&exp=1798481065&sig=843fe4421c4d30ab9aa86515ba424088&u=https%3A%2F%2Fbackdrop.com%2Fcdn%2Fshop%2Ffiles%2Fbrand-activations_6f4766f1-d093-4467-8afb-b27e4e167ef4.png%3Fv%3D1769802590",
    "https://brand-poc-test.arturo-m.workers.dev/img?v=3&exp=1798481065&sig=e6d750f7824771665514526dd14239ab&u=https%3A%2F%2Fbackdrop.com%2Fcdn%2Fshop%2Ffiles%2Foutdoor-v2.png%3Fv%3D1770140928",
    "https://brand-poc-test.arturo-m.workers.dev/img?v=3&exp=1798481065&sig=6e5e2439cc36b0cdfb7c4d24f258089e&u=https%3A%2F%2Fbackdrop.com%2Fcdn%2Fshop%2Ffiles%2Fbda-homepage.png%3Fv%3D1769802590"
  ]
}`;
