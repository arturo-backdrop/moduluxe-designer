import React, { useEffect, useState } from 'react';

// Preview of a screenshot taken in capture mode, with an editable file name.
// Save downloads the PNG; Take another goes back to camera framing.
const btnBase = {
  fontFamily: "'Figtree', sans-serif", fontSize: '0.875rem',
  fontWeight: 500, border: 'none', borderRadius: '0.75rem',
  cursor: 'pointer', transition: 'background 0.15s',
};

const safeFileName = (name) =>
  (name || '').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().replace(/\.png$/i, '') || 'Booth';

// Names already saved from this browser (the browser can't see the Downloads
// folder), newest first. Used to suggest the next free number.
const KEY = 'screenshot_names';
const loadNames = () => { try { const a = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(a) ? a : []; } catch { return []; } };
const rememberName = (n) => {
  try { localStorage.setItem(KEY, JSON.stringify([n, ...loadNames().filter(x => x.toLowerCase() !== n.toLowerCase())].slice(0, 100))); } catch { /* storage unavailable */ }
};
const baseOf = (n) => n.replace(/\s+\d+$/, '');   // "Front view 3" -> "Front view"
// First free name for a base: "Base", then "Base 2", "Base 3"... after the highest one used.
const nextName = (name, used) => {
  const base = baseOf(safeFileName(name));
  const lower = used.map(u => u.toLowerCase());
  if (!lower.includes(base.toLowerCase())) return base;
  let max = 1;
  used.forEach(u => {
    if (baseOf(u).toLowerCase() !== base.toLowerCase()) return;
    const m = u.match(/\s(\d+)$/);
    if (m) max = Math.max(max, +m[1]);
  });
  return `${base} ${max + 1}`;
};

export default function ScreenshotModal({ dataUrl, defaultName, onSave, onRetake, onClose }) {
  const [used] = useState(loadNames);
  const [name, setName] = useState(() => nextName(defaultName || 'Booth', used));
  // Last 5 distinct names (ignoring the number) shown as quick picks
  const recent = [...new Map(used.map(u => [baseOf(u).toLowerCase(), baseOf(u)])).values()].slice(0, 5);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = () => {
    const a = document.createElement('a');
    a.href = dataUrl;
    const final = safeFileName(name);
    rememberName(final);
    a.download = `${final}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    onSave?.();
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 100,
      background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '1rem', pointerEvents: 'all',
      animation: 'modalOverlayIn 0.3s ease',
    }} onClick={onClose}>
      <div role="dialog" aria-label="Screenshot preview" style={{
        background: 'white', borderRadius: '1.25rem',
        width: 'min(40rem, 95vw)', maxHeight: '92vh',
        boxShadow: '0 1.5rem 5rem rgba(0,0,0,0.2)',
        overflowY: 'auto', overflowX: 'hidden',
        animation: 'modalScaleIn 0.35s cubic-bezier(0.34,1.2,0.64,1)',
      }} onClick={e => e.stopPropagation()}>

        <div style={{ width: '100%', aspectRatio: '4/3', background: '#f0f0f0' }}>
          <img src={dataUrl} alt="Screenshot preview"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        </div>

        <div style={{ padding: '1.25rem 1.5rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
            <label htmlFor="screenshot-name" style={{ fontSize: '0.6875rem', color: '#888', fontWeight: 500 }}>File name</label>
            <div style={{
              display: 'flex', alignItems: 'center',
              background: '#fafafa', border: '1.5px solid #f0f0f0', borderRadius: '0.625rem',
            }}>
              <input id="screenshot-name" type="text" value={name} autoFocus
                onChange={e => setName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') save(); }}
                onFocus={e => { e.target.select(); e.target.parentElement.style.borderColor = '#b48b31'; }}
                onBlur={e => { e.target.parentElement.style.borderColor = '#f0f0f0'; }}
                style={{
                  flex: 1, minWidth: 0, fontFamily: "'Figtree', sans-serif", fontSize: '0.875rem',
                  color: '#1a1a1a', background: 'transparent', border: 'none', outline: 'none',
                  padding: '0.575rem 0 0.575rem 0.75rem',
                }} />
              <span style={{ fontSize: '0.875rem', color: '#bbb', padding: '0 0.75rem 0 0.15rem' }}>.png</span>
            </div>
            {recent.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.375rem', marginTop: '0.2rem' }}>
                <span style={{ fontSize: '0.6875rem', color: '#aaa' }}>Used before:</span>
                {recent.map(r => (
                  <button key={r} type="button" onClick={() => setName(nextName(r, used))}
                    style={{ ...btnBase, fontSize: '0.75rem', padding: '0.2rem 0.6rem', borderRadius: '2rem', background: '#f5f5f5', color: '#555', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {r}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.625rem' }}>
            <button onClick={onClose} style={{ ...btnBase, padding: '0.7rem 1.25rem', background: '#f5f5f5', color: '#666' }}>
              Cancel
            </button>
            <button onClick={onRetake} style={{ ...btnBase, padding: '0.7rem 1.25rem', background: '#f5f5f5', color: '#1a1a1a' }}>
              Take another
            </button>
            <button onClick={save} style={{ ...btnBase, flex: 1, padding: '0.7rem', background: '#b48b31', color: 'white' }}>
              Save
            </button>
          </div>
        </div>
      </div>
      <style>{`
        @keyframes modalScaleIn {
          from { opacity: 0; transform: scale(0.94) translateY(12px); }
          to   { opacity: 1; transform: scale(1)    translateY(0); }
        }
        @keyframes modalOverlayIn  { from { opacity: 0; } to { opacity: 1; } }
      `}</style>
    </div>
  );
}
