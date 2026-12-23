// ─────────────────────────────────────────────────────────────
// What goes where: one layout per kind of object, following the approved "Booth graphics rules" (Template Lab, 2026-12-22).
//
//   Booth style (one for the whole booth):   photo + brand color | photo + dark | ribbon | dark ribbon
//   Each surface has ONE job:   logo = counter front, tower top, header, door (high)   ·   message = ONE wall   ·   the rest = photo, plain color or ribbon
//   Never: logo or text on counter/panel sides, cards or bands around a photo, stripes or patterns, a white box behind a logo, a second headline.
//
// A layout paints on `c` (see engine.js) and returns the name of what it did. `ctx` holds the booth-wide decisions (style, tone, hero pool, who carries the logo).
// ─────────────────────────────────────────────────────────────
import { R, mg, tone, paintGround, solid, ribbon, heroLogo, lockup, photo, sub, copy, P, ink } from './engine.js';
import { lum } from './color.js';

/** Content frame of a picture: the whole canvas minus the pole faces at its ends (text and logo never go on a pole). */
const frame = (c) => R(c.padL || 0, 0, c.W - (c.padL || 0) - (c.padR || 0), c.H);
/** heroLogo with the look's logo boost (a bigger logo on towers, counters, headers and doors). */
const big = (c, ctx, r, g, o = {}) => heroLogo(c, r, g, ctx.look.logo > 1 ? { ...o, k: (o.k || 0.42) * ctx.look.logo, max: 0.9 } : o);
const shortHead = (c) => { const t = (c.b.tagline || '').trim(); return !!t && t.split(/\s+/).length <= P.maxWords; };

/** The wall that carries the message (once per booth). */
function messageWall(c, ctx, o) {
  const wide = o.kind === 'wall', f = frame(c), m = mg(c) * (wide ? 1.5 : 1);
  const first = ctx.photo ? ctx.takeHero(true) : null;
  if (first) {
    const { i } = first;
    if (wide) {
      // photo with headline only when the tower or header already carries the logo; otherwise logo + headline
      if (ctx.logoCarrier && shortHead(c)) { photo(c, { mode: 'headline', px: 0.42, i }); return 'wall-photo-headline'; }
      photo(c, { mode: 'lockup', px: 0.34, i }); return 'wall-photo-lockup';
    }
    photo(c, { mode: 'lockup', px: 0.17, area: Math.pow(c.K * 0.3, 2), i }); return 'panel-photo-lockup';
  }
  const g = tone(c, ctx.tone); paintGround(c, R(0, 0, c.W, c.H), ctx.photo ? 'solid' : 'ribbon', g);
  if (wide) lockup(c, R(f.x + m, m * 0.8, f.w * 0.6, c.H * 0.5), { ink: ink(g), bg: g, px: 0.36, area: Math.pow(c.K * 0.5, 2) });
  else lockup(c, R(f.x + m, m * 1.3, f.w - m * 2, c.H * 0.5), { ink: ink(g), bg: g, px: 0.17, area: Math.pow(c.K * 0.34, 2) });
  return wide ? 'wall-ribbon-lockup' : 'panel-ribbon-lockup';
}
/** Any other wall: a clean photo, or plain color / ribbon. No logo, no text. */
function quietWall(c, ctx) {
  const h = ctx.photo ? ctx.takeHero(false) : null;
  if (h) { photo(c, { mode: 'clean', i: h.i, variant: h.variant }); return 'wall-photo-clean'; }
  const g = tone(c, ctx.tone); paintGround(c, R(0, 0, c.W, c.H), ctx.photo ? 'solid' : 'ribbon', g); return ctx.photo ? 'wall-plain' : 'wall-ribbon';
}
/** Tower: the top third carries the logo (seen from far away). Below: one clean photo, or plain color / ribbon. */
function tower(c, ctx) {
  const t = c.H / 3, g = tone(c, ctx.tone), f = frame(c);
  const segs = c.segs || [f];                                   // a tower wrapped all the way around has one segment per face: the logo goes on each
  const logos = () => segs.forEach((sg) => big(c, ctx, R(sg.x, 0, sg.w, t), g));
  if (ctx.photo) {
    const h = ctx.look.towerBody === 'navy' ? null : ctx.takeHero(false);
    if (h) { sub(c, R(0, t, c.W, t * 2), (k) => photo(k, { mode: 'clean', i: h.i, variant: h.variant })); solid(c, R(0, 0, c.W, t), g); logos(); return c.segs ? 'tower-wrapped-photo' : 'tower-solid-photo'; }
    if (ctx.look.towerBody === 'navy') { solid(c, R(0, t, c.W, t * 2), c.b.primary); solid(c, R(0, 0, c.W, t), g); logos(); return 'tower-navy'; }
    solid(c, R(0, 0, c.W, c.H), g); logos(); return 'tower-solid';
  }
  paintGround(c, R(0, 0, c.W, c.H), 'ribbon', g); logos(); return 'tower-ribbon';
}
function header(c, ctx) { const g = tone(c, ctx.tone), f = frame(c); solid(c, R(0, 0, c.W, c.H), g); big(c, ctx, R(f.x, c.H * 0.14, f.w, c.H * 0.72), g, { k: 0.7, max: 0.6 }); return 'header-logo'; }
/** Counter front: the biggest logo. It contrasts with the wall behind it: a light brand color turns near-black. */
function counterFront(c, ctx) {
  const g = tone(c, lum(c.b.primary) > 0.75 ? 'dark' : ctx.tone);
  if (!ctx.photo) { paintGround(c, R(0, 0, c.W, c.H), 'ribbon', g, { per: 1.3 }); heroLogo(c, R(0, c.H * 0.06, c.W, c.H * 0.56), g, { k: 0.5 }); return 'counter-ribbon-logo'; }
  solid(c, R(0, 0, c.W, c.H), g); big(c, ctx, R(0, 0, c.W, c.H), g); return 'counter-logo';
}
/** Sides carry no logo: plain color, near-black, or the ribbon continuing from the front. */
function side(c, ctx, o) {
  const g = tone(c, o.kind === 'counterSide' && lum(c.b.primary) > 0.75 ? 'dark' : ctx.tone);
  if (!ctx.photo && o.kind === 'counterSide') { paintGround(c, R(0, 0, c.W, c.H), 'ribbon', g, { per: 1.3, ph: 4.7 }); return 'counter-side-ribbon'; }
  solid(c, R(0, 0, c.W, c.H), g); return o.kind === 'counterSide' ? 'counter-side-plain' : 'side-plain';
}
/** Door: logo high (above the handle) on brand color or near-black; ribbon in a ribbon booth. */
function door(c, ctx) {
  const g = tone(c, ctx.tone); paintGround(c, R(0, 0, c.W, c.H), ctx.photo ? 'solid' : 'ribbon', g); heroLogo(c, R(0, c.H * 0.08, c.W, c.H * 0.35), g, { max: 0.7 }); return ctx.photo ? 'door-logo' : 'door-ribbon-logo';
}
const plain = (c, ctx) => { solid(c, R(0, 0, c.W, c.H), tone(c, ctx.tone)); return 'plain'; };

/** Paint object `o` on `c`; returns the layout name. `o.main` marks the wall that carries the message. */
export function paintObject(c, ctx, o) {
  switch (o.kind) {
    case 'wall': case 'panel': return o.main ? messageWall(c, ctx, o) : quietWall(c, ctx);
    case 'tower': return tower(c, ctx);
    case 'header': return header(c, ctx);
    case 'counter': return counterFront(c, ctx);
    case 'side': case 'counterSide': return side(c, ctx, o);
    case 'door': return door(c, ctx);
    default: return plain(c, ctx);                       // canopy, pole on its own
  }
}
export { copy, ribbon };
