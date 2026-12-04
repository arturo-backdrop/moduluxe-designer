// Diagonal, repeated backdrop.com logo watermark for screenshots. It is drawn
// on the captured image only (never in the 3D scene), at low opacity with a
// light silhouette under the logo so it reads on any background without
// hiding the render.
const LOGO_URL = `${import.meta.env.BASE_URL}backdrop-logo.png`;

let logoPromise = null;
const loadLogo = () => (logoPromise ||= (async () => {
  const img = new Image();
  img.src = LOGO_URL;
  await img.decode();
  return img;
})().catch((e) => { logoPromise = null; throw e; }));

export async function addWatermark(dataUrl) {
  const [img, logo] = await Promise.all([
    (async () => { const i = new Image(); i.src = dataUrl; await i.decode(); return i; })(),
    loadLogo(),
  ]);

  const { width: w, height: h } = img;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0);

  // Logo pre-scaled once (the source is 3419 px wide), plus a white silhouette of it
  const lw = Math.round(w * 0.13), lh = Math.round(lw * logo.height / logo.width);
  const color = document.createElement('canvas');
  color.width = lw; color.height = lh;
  color.getContext('2d').drawImage(logo, 0, 0, lw, lh);
  const white = document.createElement('canvas');
  white.width = lw; white.height = lh;
  const wctx = white.getContext('2d');
  wctx.drawImage(color, 0, 0);
  wctx.globalCompositeOperation = 'source-in';
  wctx.fillStyle = '#fff';
  wctx.fillRect(0, 0, lw, lh);

  const stepX = lw * 1.9, stepY = lh * 2.6;
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 6);
  const reach = Math.hypot(w, h) / 2 + stepX;
  let row = 0;
  for (let y = -reach; y <= reach; y += stepY, row++) {
    const offset = row % 2 ? stepX / 2 : 0;   // stagger rows
    for (let x = -reach + offset; x <= reach; x += stepX) {
      ctx.globalAlpha = 0.28;
      ctx.drawImage(white, x - lw / 2 + 1.5, y - lh / 2 + 1.5);
      ctx.globalAlpha = 0.2;
      ctx.drawImage(color, x - lw / 2, y - lh / 2);
    }
  }
  ctx.globalAlpha = 1;
  return cv.toDataURL('image/png');
}
