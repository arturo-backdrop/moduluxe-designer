// 4:3 viewfinder shared by the capture overlay (what the user sees) and the
// engine's captureFrame (what gets cropped), so both always match.
// w/h are CSS pixels of the viewport canvas (full window).
export const VIEWFINDER_ASPECT = 4 / 3;

export function viewfinderRect(w, h) {
  const fw = Math.round(Math.min(w * 0.72, h * 0.72 * VIEWFINDER_ASPECT));
  const fh = Math.round(fw / VIEWFINDER_ASPECT);
  const x = Math.round((w - fw) / 2);
  const y = Math.round((h - fh) / 2) - Math.round(h * 0.04);
  return { x, y, w: fw, h: fh };
}
