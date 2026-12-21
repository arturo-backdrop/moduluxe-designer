// ─────────────────────────────────────────────────────────────
// Template recipes. A recipe is a small function that paints one picture for one kind of surface.
//   kind   wall (a scene of touching panels) | tower (narrow scene) | header | counter | side | pole | canopy
//   need   'L0' logo + colors | 'L1' also needs a headline (tagline or name) | 'L2' also needs a usable hero image
// Each recipe reads the same context `c` (see draw.js) and never leaves anything blank.
// Looks differ by c.ch (sober / modern / playful) through ground(), decor() and the type weight; recipes only decide the LAYOUT.
// ─────────────────────────────────────────────────────────────
import { TUNE } from './tune.js';
import { ground, decor, band, scrim, pool, detailFocus, detailZoom, drawText, drawLogo, bigLogoBox, smallLogoBox, marginPx, zoneOf, fitHero, drawCover, drawBackdrop, roundRect, quietZone, cropLoss, rgba, tint, shade, mix, inkOn } from './draw.js';

const R = (x, y, w, h) => ({ x, y, w, h });
const headline = (c) => c.headline || null;
const hasText = (c) => !!headline(c);

/** Place the logo inside `frame`: at most `size` big, anchored by opt.ha / opt.va (plate etc. pass through to drawLogo). */
function logoIn(c, frame, size, opt) { const w = Math.min(size.w, frame.w), h = Math.min(size.h, frame.h); const ha = opt.ha || 'c', va = opt.va || 'm'; const bx = ha === 'l' ? frame.x : ha === 'r' ? frame.x + frame.w - w : frame.x + (frame.w - w) / 2, by = va === 't' ? frame.y : va === 'b' ? frame.y + frame.h - h : frame.y + (frame.h - h) / 2; return drawLogo(c, R(bx, by, w, h), { ...opt, ha, va }); }

/** After a hero is painted into `r`: the headline goes in its quietest spot (soft scrim only if needed), the logo in a corner. */
function overlay(c, r, o = {}) {
  const m = marginPx(c); let tz = null;
  const { text = true, tw = 0.84, th = 0.3, prefer = null, small = true } = o;
  if (text && hasText(c)) {
    const inner = R(r.x + m, r.y + m, r.w - m * 2, r.h - m * 2);
    tz = quietZone(c.cv, inner, Math.min(inner.w * tw, inner.w), Math.min(inner.h * th, inner.h), prefer);
    const dark = tz.lum > 0.5, col = dark ? '#0b0d12' : '#ffffff', pad = m * 0.7, sr = R(tz.x - pad, tz.y - pad, tz.w + pad * 2, tz.h + pad * 2);
    if (tz.spread > 0.04 || (tz.lum > 0.25 && tz.lum < 0.6)) pool(c, R(sr.x - sr.w * 0.18, sr.y - sr.h * 0.35, sr.w * 1.36, sr.h * 1.7), dark ? '#ffffff' : '#000000', Math.min(0.75, 0.42 + tz.spread * 2));
    drawText(c, headline(c), tz, { align: 'l', va: 'm', color: col, maxPx: c.pm * TUNE.HEADLINE_MAX_M });
  }
  const size = small ? smallLogoBox(c, r) : bigLogoBox(c, r);
  let spot = { ha: 'l', va: 't' };
  if (o.corner) spot = o.corner; else if (tz) spot = tz.y + tz.h / 2 < r.y + r.h / 2 ? { ha: 'l', va: 'b' } : { ha: 'l', va: 't' };
  logoIn(c, R(r.x + m, r.y + m, r.w - m * 2, r.h - m * 2), size, spot);
  return tz;
}

// ═══ WALL (a scene of touching panels, usually tall) ═════════════════════════════════
const wall0_corner = (c) => { const z = zoneOf(c); ground(c); decor(c); if (c.main) logoIn(c, R(z.x, z.y, z.w, z.h * 0.9), bigLogoBox(c, z), { ha: 'c', va: 'm' }); else { const m = marginPx(c); logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h - m * 2), smallLogoBox(c, z), { ha: 'l', va: 'b' }); } };
const wall0_center = (c) => { const z = zoneOf(c); ground(c); decor(c); logoIn(c, R(z.x, z.y + z.h * 0.18, z.w, z.h * 0.5), bigLogoBox(c, z), { ha: 'c', va: 'm' }); };
const wall0_band = (c) => { const z = zoneOf(c); ground(c); band(c, R(0, z.y + z.h * 0.6, c.W, z.h * 0.2)); const m = marginPx(c); logoIn(c, R(z.x + m, z.y + z.h * 0.6, z.w - m * 2, z.h * 0.2), smallLogoBox(c, z), { ha: 'c', va: 'm' }); };
const wall0_arc = (c) => {
  const z = zoneOf(c); ground(c); const x = c.x, r = Math.max(c.W, c.H * 0.5) * 0.9;
  x.save(); x.fillStyle = rgba(c.pal.accent, c.ch === 'sober' ? 0.25 : 0.92); x.beginPath(); x.arc(c.W * 0.95, c.H * 0.98, r, 0, Math.PI * 2); x.fill(); x.restore();
  decor(c, R(0, 0, c.W, c.H), 0.5); const m = marginPx(c); logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h - m * 2), c.main ? bigLogoBox(c, z) : smallLogoBox(c, z), { ha: c.main ? 'c' : 'l', va: c.main ? 'm' : 't' });
};
const wall1_left = (c) => {
  const z = zoneOf(c), m = marginPx(c); ground(c); decor(c);
  const tb = R(z.x + m, z.y + z.h * 0.18, z.w - m * 2, z.h * 0.36);
  const tr = drawText(c, headline(c), tb, { align: 'l', va: 'b', maxPx: c.pm * TUNE.HEADLINE_MAX_M });
  if (tr) band(c, R(tr.x, tr.y + tr.h + m * 0.5, Math.min(c.W * 0.22, c.pm * 0.5), Math.max(4, c.H * 0.008)), c.pal.accent);
  logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h - m * 2), smallLogoBox(c, z), { ha: 'l', va: 'b' });
};
const wall1_center = (c) => {
  const z = zoneOf(c), m = marginPx(c); ground(c); decor(c);
  drawText(c, headline(c), R(z.x + m, z.y + z.h * 0.3, z.w - m * 2, z.h * 0.34), { align: 'c', va: 'm', maxPx: c.pm * TUNE.HEADLINE_MAX_M });
  logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h * 0.2), smallLogoBox(c, z), { ha: 'c', va: 't' });
};
const wall1_band = (c) => {
  const z = zoneOf(c), m = marginPx(c); ground(c); decor(c, R(0, 0, c.W, c.H), 0.6);
  const bh = z.h * 0.3, by = z.y + z.h * 0.34; band(c, R(0, by, c.W, bh));
  drawText(c, headline(c), R(z.x + m, by + bh * 0.1, z.w - m * 2, bh * 0.8), { align: 'c', va: 'm', maxPx: c.pm * TUNE.HEADLINE_MAX_M });
  logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h * 0.22), smallLogoBox(c, z), { ha: 'c', va: 't' });
};
const wall1_block = (c) => {
  const z = zoneOf(c), m = marginPx(c); ground(c); decor(c, R(0, 0, c.W, c.H), 0.5);
  const bh = z.h * 0.36; band(c, R(0, z.y, c.W, bh)); logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, bh - m * 2), bigLogoBox(c, z), { ha: 'c', va: 'm', plate: 'auto' });
  drawText(c, headline(c), R(z.x + m, z.y + bh + m, z.w - m * 2, z.h * 0.34), { align: 'l', va: 't', maxPx: c.pm * TUNE.HEADLINE_MAX_M });
};
// L2: hero on the wall
const wall2_full = (c) => { const z = zoneOf(c); const r = R(0, 0, c.W, c.H); c.heroMode = fitHero(c, c.hero, r, c.hero.a.focus).mode; overlay(c, z, { small: !c.main ? true : true }); };
const wall2_split = (c) => {
  const z = zoneOf(c), m = marginPx(c), horiz = c.W >= c.H * 0.8; ground(c); decor(c, R(0, 0, c.W, c.H), 0.5);
  if (horiz) {
    const hw = c.W * 0.62, hr = R(c.W - hw, 0, hw, c.H); c.heroMode = fitHero(c, c.hero, hr, c.hero.a.focus, { maxCrop: 0.5 }).mode;
    const bx = R(m, m, c.W - hw - m * 2, c.H - m * 2); logoIn(c, bx, smallLogoBox(c, z), { ha: 'l', va: 't' });
    drawText(c, headline(c), R(bx.x, bx.y + bx.h * 0.28, bx.w, bx.h * 0.5), { align: 'l', va: 'm', maxPx: c.pm * TUNE.HEADLINE_MAX_M });
  } else {
    const hh = z.h * 0.58, hr = R(0, z.y, c.W, hh); c.heroMode = fitHero(c, c.hero, hr, c.hero.a.focus, { maxCrop: 0.5 }).mode;
    logoIn(c, R(m, z.y + hh + m, c.W - m * 2, z.h * 0.16), bigLogoBox(c, z), { ha: 'c', va: 't' });
    drawText(c, headline(c), R(m, z.y + hh + z.h * 0.17 + m, c.W - m * 2, z.h * 0.2), { align: 'c', va: 't', maxPx: c.pm * TUNE.HEADLINE_MAX_M * 0.7 });
  }
};
const wall2_band = (c) => {
  const z = zoneOf(c), m = marginPx(c); ground(c); const bh = z.h * 0.22, hr = R(0, 0, c.W, c.H - bh); c.heroMode = fitHero(c, c.hero, hr, c.hero.a.focus, { maxCrop: 0.5 }).mode;
  const by = c.H - bh; ground(c, R(0, by, c.W, bh), 'flat'); band(c, R(0, by, c.W, Math.max(3, c.H * 0.006)), c.pal.accent);
  const wide = c.W > c.H * 0.9, fr = R(m, by + m * 0.6, c.W - m * 2, bh - m * 1.2);
  if (wide) { logoIn(c, R(fr.x, fr.y, fr.w * 0.4, fr.h), smallLogoBox(c, z), { ha: 'l', va: 'm' }); drawText(c, headline(c), R(fr.x + fr.w * 0.46, fr.y, fr.w * 0.54, fr.h), { align: 'r', va: 'm', maxPx: fr.h * 0.5 }); }
  else { logoIn(c, R(fr.x, fr.y, fr.w, fr.h * 0.5), smallLogoBox(c, z), { ha: 'c', va: 'm' }); drawText(c, headline(c), R(fr.x, fr.y + fr.h * 0.55, fr.w, fr.h * 0.45), { align: 'c', va: 'm', maxPx: fr.h * 0.3 }); }
};
const wall2_frame = (c) => {
  const z = zoneOf(c), m = marginPx(c) * 1.6; ground(c); decor(c, R(0, 0, c.W, c.H), 0.5);
  const inner = R(m, z.y + m, c.W - m * 2, z.h * 0.62), a = c.hero.a.aspect, ra = inner.w / inner.h;
  let w = inner.w, h = w / a; if (h > inner.h) { h = inner.h; w = h * a; } const hr = R(inner.x + (inner.w - w) / 2, inner.y + (inner.h - h) / 2, w, h);
  c.x.save(); roundRect(c.x, hr.x, hr.y, hr.w, hr.h, Math.min(hr.w, hr.h) * (c.ch === 'playful' ? 0.08 : c.ch === 'sober' ? 0.0 : 0.03)); c.x.clip(); c.x.drawImage(c.hero.img, hr.x, hr.y, hr.w, hr.h); c.x.restore();
  c.heroMode = 'whole'; const under = R(m, hr.y + hr.h + m, c.W - m * 2, z.y + z.h - (hr.y + hr.h) - m * 2);
  logoIn(c, R(under.x, under.y, under.w, under.h * 0.5), smallLogoBox(c, z), { ha: 'l', va: 't' }); drawText(c, headline(c), R(under.x, under.y + under.h * 0.5, under.w, under.h * 0.5), { align: 'l', va: 't', maxPx: c.pm * 0.12 });
};
const wall2_detail = (c) => { const r = R(0, 0, c.W, c.H); drawCover(c, c.hero, r, detailFocus(c), detailZoom(c)); c.heroMode = 'detail'; scrim(c, R(0, c.H * 0.6, c.W, c.H * 0.4), 'bottom', '#000000', 0.35); const m = marginPx(c); logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2), smallLogoBox(c, zoneOf(c)), { ha: 'l', va: 'b' }); };

// ═══ TOWER / DOOR (narrow tall scene; the context zone keeps door content above the handle) ═══
const tower0_logo = (c) => { const z = zoneOf(c), m = marginPx(c); ground(c); decor(c); logoIn(c, R(z.x + m, z.y, z.w - m * 2, z.h), { w: z.w * 0.8, h: z.h * 0.3 }, { ha: 'c', va: 'm' }); };
const tower0_stripe = (c) => { const z = zoneOf(c), m = marginPx(c); ground(c); band(c, R(0, z.y + z.h * 0.72, c.W, z.h * 0.28)); decor(c, R(0, z.y, c.W, z.h * 0.72), 0.8); logoIn(c, R(z.x + m, z.y + z.h * 0.12, z.w - m * 2, z.h * 0.45), { w: z.w * 0.78, h: z.h * 0.25 }, { ha: 'c', va: 'm' }); };
const tower0_top = (c) => { const z = zoneOf(c), m = marginPx(c); ground(c); decor(c); logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h * 0.3), { w: z.w * 0.76, h: z.h * 0.22 }, { ha: 'c', va: 't' }); band(c, R(c.W * 0.14, z.y + z.h * 0.36, c.W * 0.72, Math.max(4, c.H * 0.006))); };
const tower1_words = (c) => {
  const z = zoneOf(c), m = marginPx(c); ground(c); decor(c, R(0, 0, c.W, c.H), 0.6);
  drawText(c, headline(c), R(z.x + m, z.y + z.h * 0.12, z.w - m * 2, z.h * 0.52), { align: 'l', va: 'm', maxPx: c.pm * TUNE.HEADLINE_MAX_M, maxLines: 6 });
  logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h - m * 2), { w: z.w * 0.7, h: z.h * 0.12 }, { ha: 'l', va: 'b' });
};
const tower1_vertical = (c) => {
  const z = zoneOf(c), m = marginPx(c); ground(c); decor(c, R(0, 0, c.W, c.H), 0.6);
  const t = headline(c), x = c.x; x.save(); x.translate(c.W * 0.5, z.y + z.h * 0.55); x.rotate(-Math.PI / 2);
  const bw = z.h * 0.7, bh = c.W * 0.74;
  const col = inkOn(c.pal.g1);
  drawText(c, t, { x: -bw / 2, y: -bh / 2, w: bw, h: bh }, { align: 'c', va: 'm', color: col, maxLines: 2, maxPx: bh * 0.5 }); x.restore();
  logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h * 0.16), { w: z.w * 0.7, h: z.h * 0.12 }, { ha: 'c', va: 't' });
};
const tower2_hero = (c) => { const z = zoneOf(c), m = marginPx(c); drawCover(c, c.hero, R(0, 0, c.W, c.H), detailFocus(c), detailZoom(c)); c.heroMode = 'detail'; scrim(c, R(0, c.H * 0.55, c.W, c.H * 0.45), 'bottom', '#000000', 0.4); logoIn(c, R(z.x + m, z.y + m, z.w - m * 2, z.h - m * 2), { w: z.w * 0.76, h: z.h * 0.12 }, { ha: 'c', va: 'b', plate: 'auto' }); };
const tower2_split = (c) => {
  const z = zoneOf(c), m = marginPx(c); ground(c); const hh = z.h * 0.55; c.heroMode = fitHero(c, c.hero, R(0, z.y, c.W, hh), c.hero.a.focus, { maxCrop: 0.8 }).mode;
  logoIn(c, R(z.x + m, z.y + hh + m, z.w - m * 2, z.h - hh - m * 2), { w: z.w * 0.76, h: z.h * 0.2 }, { ha: 'c', va: 'm' });
};

// ═══ HEADER (wide and short) ═════════════════════════════════════════════════════════
const header0_left = (c) => { const m = marginPx(c) * 0.7; ground(c); decor(c); band(c, R(0, c.H - Math.max(4, c.H * 0.07), c.W, Math.max(4, c.H * 0.07))); logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2 - c.H * 0.07), { w: c.W * 0.5, h: c.H * 0.62 }, { ha: 'l', va: 'm' }); };
const header0_center = (c) => { const m = marginPx(c) * 0.7; ground(c); decor(c); logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2), { w: c.W * 0.55, h: c.H * 0.66 }, { ha: 'c', va: 'm' }); };
const header0_stripe = (c) => { const m = marginPx(c) * 0.7; ground(c); band(c, R(0, c.H * 0.7, c.W, c.H * 0.3)); decor(c, R(0, 0, c.W, c.H * 0.7), 0.8); logoIn(c, R(m, m * 0.5, c.W - m * 2, c.H * 0.7 - m), { w: c.W * 0.5, h: c.H * 0.5 }, { ha: 'c', va: 'm' }); };
const header1_split = (c) => {
  const m = marginPx(c) * 0.7; ground(c); const aw = c.W * 0.46; band(c, R(c.W - aw, 0, aw, c.H));
  logoIn(c, R(m, m, c.W - aw - m * 2, c.H - m * 2), { w: c.W * 0.4, h: c.H * 0.64 }, { ha: 'c', va: 'm' });
  drawText(c, headline(c), R(c.W - aw + m, m, aw - m * 2, c.H - m * 2), { align: 'c', va: 'm', maxLines: 2 });
};
const header1_text = (c) => {
  const m = marginPx(c) * 0.7; ground(c); decor(c);
  logoIn(c, R(m, m, c.W * 0.22, c.H - m * 2), { w: c.W * 0.2, h: c.H * 0.6 }, { ha: 'l', va: 'm' });
  drawText(c, headline(c), R(c.W * 0.28, m, c.W * 0.68, c.H - m * 2), { align: 'c', va: 'm', maxLines: 2 });
};
const header2_hero = (c) => {
  const m = marginPx(c) * 0.7; drawCover(c, c.hero, R(0, 0, c.W, c.H), detailFocus(c), 1.4); c.heroMode = 'detail';
  scrim(c, R(0, 0, c.W * 0.6, c.H), 'left', '#000000', 0.55); logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2), { w: c.W * 0.34, h: c.H * 0.64 }, { ha: 'l', va: 'm', plate: 'auto' });
  if (hasText(c)) drawText(c, headline(c), R(c.W * 0.55, m, c.W * 0.41, c.H - m * 2), { align: 'r', va: 'm', color: '#ffffff', maxLines: 2 });
};

// ═══ COUNTER (front faces) ═══════════════════════════════════════════════════════════
const counter0_logo = (c) => { const m = marginPx(c); ground(c); decor(c); logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2), { w: c.W * 0.84, h: c.H * 0.56 }, { ha: 'c', va: 'm' }); };
const counter0_stripe = (c) => { const m = marginPx(c); ground(c); band(c, R(0, 0, c.W, c.H * 0.14)); decor(c, R(0, c.H * 0.14, c.W, c.H * 0.86), 0.8); logoIn(c, R(m, c.H * 0.14 + m, c.W - m * 2, c.H * 0.86 - m * 2), { w: c.W * 0.82, h: c.H * 0.5 }, { ha: 'c', va: 'm' }); };
const counter0_block = (c) => { const m = marginPx(c); ground(c); c.x.save(); c.x.fillStyle = rgba(c.pal.accent, c.ch === 'sober' ? 0.3 : 0.95); c.x.beginPath(); c.x.moveTo(0, c.H); c.x.lineTo(c.W * 0.62, c.H); c.x.lineTo(0, c.H * 0.35); c.x.closePath(); c.x.fill(); c.x.restore(); logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2), { w: c.W * 0.82, h: c.H * 0.52 }, { ha: 'c', va: 'm' }); };
const counter1_tag = (c) => { const m = marginPx(c); ground(c); decor(c); logoIn(c, R(m, m, c.W - m * 2, c.H * 0.56), { w: c.W * 0.7, h: c.H * 0.4 }, { ha: 'c', va: 'b' }); drawText(c, headline(c), R(m, c.H * 0.64, c.W - m * 2, c.H * 0.24), { align: 'c', va: 't', maxLines: 2, maxPx: c.H * 0.1 }); };
const counter2_hero = (c) => { const m = marginPx(c); drawCover(c, c.hero, R(0, 0, c.W, c.H), detailFocus(c), 1.5); c.heroMode = 'detail'; scrim(c, R(0, c.H * 0.45, c.W, c.H * 0.55), 'bottom', '#000000', 0.5); logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2), { w: c.W * 0.6, h: c.H * 0.28 }, { ha: 'c', va: 'b', plate: 'auto' }); };

// ═══ SIDES, POLES, CANOPY ═══════════════════════════════════════════════════════════
const side0_solid = (c) => { ground(c); decor(c, R(0, 0, c.W, c.H), 0.5); if (c.W >= c.pm * 0.28) { const m = marginPx(c) * 0.5; logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2), { w: c.W * 0.8, h: c.H * 0.1 }, { ha: 'c', va: 'm' }); } };
const side0_stripe = (c) => { ground(c); band(c, R(c.W * 0.4, 0, c.W * 0.2, c.H)); };
const side0_accent = (c) => { ground(c, undefined, 'accent'); decor(c, R(0, 0, c.W, c.H), 0.4); };
const side0_foot = (c) => { ground(c); band(c, R(0, c.H * 0.85, c.W, c.H * 0.15)); };
const pole0_primary = (c) => ground(c, undefined, 'flat');
const pole0_accent = (c) => ground(c, undefined, 'accent');
const pole0_gradient = (c) => ground(c, undefined, 'vert');
const canopy0_logo = (c) => { const m = marginPx(c); ground(c); decor(c); logoIn(c, R(m, m, c.W - m * 2, c.H - m * 2), { w: c.W * 0.5, h: c.H * 0.4 }, { ha: 'c', va: 'm' }); };

/** All recipes. `size` = a typical surface in metres, used by the gallery. */
export const RECIPES = [
  { id: 'wall0_corner', kind: 'wall', need: 'L0', label: 'Field, logo in corner (big on the main wall)', size: [2.9, 2.37], fn: wall0_corner },
  { id: 'wall0_center', kind: 'wall', need: 'L0', label: 'Big centred logo', size: [2.9, 2.37], fn: wall0_center },
  { id: 'wall0_band', kind: 'wall', need: 'L0', label: 'Accent band with logo', size: [2.9, 2.37], fn: wall0_band },
  { id: 'wall0_arc', kind: 'wall', need: 'L0', label: 'Accent shape and logo', size: [2.9, 2.37], fn: wall0_arc },
  { id: 'wall1_left', kind: 'wall', need: 'L1', label: 'Headline left, logo small', size: [2.9, 2.37], fn: wall1_left },
  { id: 'wall1_center', kind: 'wall', need: 'L1', label: 'Centred headline, logo on top', size: [2.9, 2.37], fn: wall1_center },
  { id: 'wall1_band', kind: 'wall', need: 'L1', label: 'Headline on an accent band', size: [2.9, 2.37], fn: wall1_band },
  { id: 'wall1_block', kind: 'wall', need: 'L1', label: 'Logo block on top, headline below', size: [2.9, 2.37], fn: wall1_block },
  { id: 'wall2_full', kind: 'wall', need: 'L2', label: 'Full hero, headline in the quiet zone', size: [2.9, 2.37], fn: wall2_full },
  { id: 'wall2_split', kind: 'wall', need: 'L2', label: 'Hero beside / above a color block', size: [2.9, 2.37], fn: wall2_split },
  { id: 'wall2_band', kind: 'wall', need: 'L2', label: 'Hero with a brand band below', size: [2.9, 2.37], fn: wall2_band },
  { id: 'wall2_frame', kind: 'wall', need: 'L2', label: 'Hero kept whole in a frame', size: [2.9, 2.37], fn: wall2_frame },
  { id: 'wall2_detail', kind: 'wall', need: 'L2', label: 'Detail crop (side panels)', size: [0.97, 2.37], fn: wall2_detail, detail: true },
  { id: 'tower0_logo', kind: 'tower', need: 'L0', label: 'Logo centred', size: [0.5, 2.37], fn: tower0_logo },
  { id: 'tower0_stripe', kind: 'tower', need: 'L0', label: 'Accent foot, logo above', size: [0.5, 2.37], fn: tower0_stripe },
  { id: 'tower0_top', kind: 'tower', need: 'L0', label: 'Logo on top, rule below', size: [0.5, 2.37], fn: tower0_top },
  { id: 'tower1_words', kind: 'tower', need: 'L1', label: 'Stacked words, logo at the foot', size: [0.5, 2.37], fn: tower1_words },
  { id: 'tower1_vertical', kind: 'tower', need: 'L1', label: 'Vertical headline', size: [0.5, 2.37], fn: tower1_vertical },
  { id: 'tower2_hero', kind: 'tower', need: 'L2', label: 'Detail crop with logo plate', size: [0.5, 2.37], fn: tower2_hero, detail: true },
  { id: 'tower2_split', kind: 'tower', need: 'L2', label: 'Hero on top, logo below', size: [0.5, 2.37], fn: tower2_split },
  { id: 'header0_left', kind: 'header', need: 'L0', label: 'Logo left, accent line', size: [1.2, 0.48], fn: header0_left },
  { id: 'header0_center', kind: 'header', need: 'L0', label: 'Logo centred', size: [1.2, 0.48], fn: header0_center },
  { id: 'header0_stripe', kind: 'header', need: 'L0', label: 'Accent stripe below the logo', size: [1.2, 0.48], fn: header0_stripe },
  { id: 'header1_split', kind: 'header', need: 'L1', label: 'Logo | accent block with headline', size: [1.2, 0.48], fn: header1_split },
  { id: 'header1_text', kind: 'header', need: 'L1', label: 'Small logo, headline', size: [1.2, 0.48], fn: header1_text },
  { id: 'header2_hero', kind: 'header', need: 'L2', label: 'Hero strip with logo', size: [1.2, 0.48], fn: header2_hero, detail: true },
  { id: 'counter0_logo', kind: 'counter', need: 'L0', label: 'Big centred logo', size: [0.98, 0.96], fn: counter0_logo },
  { id: 'counter0_stripe', kind: 'counter', need: 'L0', label: 'Accent stripe on top', size: [0.98, 0.96], fn: counter0_stripe },
  { id: 'counter0_block', kind: 'counter', need: 'L0', label: 'Accent corner shape', size: [0.98, 0.96], fn: counter0_block },
  { id: 'counter1_tag', kind: 'counter', need: 'L1', label: 'Logo with tagline under it', size: [0.98, 0.96], fn: counter1_tag },
  { id: 'counter2_hero', kind: 'counter', need: 'L2', label: 'Photo detail with logo plate', size: [0.98, 0.96], fn: counter2_hero, detail: true },
  { id: 'side0_solid', kind: 'side', need: 'L0', label: 'Brand field (tiny logo if wide enough)', size: [0.4, 0.96], fn: side0_solid },
  { id: 'side0_stripe', kind: 'side', need: 'L0', label: 'Center stripe', size: [0.4, 0.96], fn: side0_stripe },
  { id: 'side0_accent', kind: 'side', need: 'L0', label: 'Accent field', size: [0.4, 0.96], fn: side0_accent },
  { id: 'side0_foot', kind: 'side', need: 'L0', label: 'Accent foot', size: [0.4, 0.96], fn: side0_foot },
  { id: 'pole0_primary', kind: 'pole', need: 'L0', label: 'Primary color', size: [0.05, 2.37], fn: pole0_primary },
  { id: 'pole0_accent', kind: 'pole', need: 'L0', label: 'Secondary color', size: [0.05, 2.37], fn: pole0_accent },
  { id: 'pole0_gradient', kind: 'pole', need: 'L0', label: 'Gradient', size: [0.05, 2.37], fn: pole0_gradient },
  { id: 'canopy0_logo', kind: 'canopy', need: 'L0', label: 'Field with small centred logo', size: [1.0, 1.0], fn: canopy0_logo },
];
export const recipeById = Object.fromEntries(RECIPES.map((r) => [r.id, r]));
export const levelRank = { L0: 0, L1: 1, L2: 2 };
