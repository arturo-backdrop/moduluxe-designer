// Diagonal, repeated text watermark for screenshots. It is drawn on the
// captured image only (never in the 3D scene), at low opacity with a light and
// a dark pass so it reads on any background without hiding the render.
export const WATERMARK_TEXT = 'MODULUXE DESIGNER';

export async function addWatermark(dataUrl, text = WATERMARK_TEXT) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  try { await document.fonts?.ready; } catch { /* fonts API unavailable */ }

  const { width: w, height: h } = img;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0);

  const fontPx = Math.round(w * 0.032);
  ctx.font = `700 ${fontPx}px Figtree, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const stepX = ctx.measureText(text).width + fontPx * 3;
  const stepY = fontPx * 4.5;

  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 6);
  const reach = Math.hypot(w, h) / 2 + stepX;
  let row = 0;
  for (let y = -reach; y <= reach; y += stepY, row++) {
    const offset = row % 2 ? stepX / 2 : 0;   // stagger rows
    for (let x = -reach + offset; x <= reach; x += stepX) {
      ctx.fillStyle = 'rgba(0,0,0,0.10)';
      ctx.fillText(text, x + 1.5, y + 1.5);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillText(text, x, y);
    }
  }
  return cv.toDataURL('image/png');
}
