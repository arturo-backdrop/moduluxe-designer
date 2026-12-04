import React, { useEffect, useState } from 'react';
import { viewfinderRect } from '../viewfinder.js';

// Camera-framing mode shared by the AI render and the screenshot flows:
// dark mask with a 4:3 viewfinder, zoom buttons, Cancel and a confirm button.
// The parent hides the rest of the UI and does the actual capture in onCapture.
const ZOOM_BTNS = [
  { detail: 1,  title: 'Zoom in',  path: <><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></> },
  { detail: -1, title: 'Zoom out', path: <><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></> },
];

const IS_TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

export default function CaptureOverlay({ title = 'Position your booth, then capture', tip, confirmLabel = 'Capture & Continue', onCancel, onCapture }) {
  const [win, setWin] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const onResize = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const { x: fx, y: fy, w: frameW, h: frameH } = viewfinderRect(win.w, win.h);
  const c = 22; // corner line length
  const r = 10; // border radius

  return (
    <>
      <div style={{ position: 'absolute', inset: 0, zIndex: 20, pointerEvents: 'none', animation: 'captureOverlayIn 0.4s ease' }}>
        <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
          <defs>
            <mask id="vfMask">
              <rect width="100%" height="100%" fill="white"/>
              <rect x={fx} y={fy} width={frameW} height={frameH} rx={r} fill="black"/>
            </mask>
          </defs>
          <rect width="100%" height="100%" fill="rgba(0,0,0,0.62)" mask="url(#vfMask)"/>
          {[[fx,fy,1,1],[fx+frameW,fy,-1,1],[fx,fy+frameH,1,-1],[fx+frameW,fy+frameH,-1,-1]].map(([x,y,dx,dy],i)=>(
            <g key={i}>
              <line x1={x} y1={y} x2={x+dx*c} y2={y} stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
              <line x1={x} y1={y} x2={x} y2={y+dy*c} stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
            </g>
          ))}
        </svg>

        {/* Camera controls hint — same pill style as the toolbar hints */}
        <div style={{
          position: 'absolute', left: 0, right: 0, bottom: '5.25rem',
          display: 'flex', justifyContent: 'center', pointerEvents: 'none',
          animation: 'captureBannerIn 0.45s cubic-bezier(0.22,1,0.36,1)',
        }}>
          <div style={{
            fontFamily: "'Figtree', sans-serif", fontSize: '0.6875rem', color: 'white',
            background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)',
            borderRadius: '2rem', padding: '0.3rem 0.875rem',
            letterSpacing: '0.02em', whiteSpace: 'nowrap',
          }}>
            {IS_TOUCH
              ? 'Orbit: one finger · Pan & zoom: two fingers'
              : 'Orbit: left click + drag · Pan: right click + drag · Zoom: scroll'}
          </div>
        </div>

        {/* Bottom banner */}
        <div style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          gap: '0.75rem',
          padding: '1.25rem 2rem',
          background: 'linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 100%)',
          pointerEvents: 'all',
          animation: 'captureBannerIn 0.45s cubic-bezier(0.22,1,0.36,1)',
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem', marginRight: '0.25rem' }}>
            <span style={{
              color: 'white', fontSize: '0.9375rem', fontWeight: 400,
              fontFamily: "'Figtree', sans-serif",
              textShadow: '0 1px 4px rgba(0,0,0,0.5)',
            }}>
              {title}
            </span>
            {tip && (
              <span style={{
                color: 'rgba(255,255,255,0.55)', fontSize: '0.75rem', fontWeight: 400,
                fontFamily: "'Figtree', sans-serif",
                textShadow: '0 1px 4px rgba(0,0,0,0.5)',
              }}>
                {tip}
              </span>
            )}
          </div>
          {ZOOM_BTNS.map(({ detail, title: t, path }) => (
            <button key={detail} title={t}
              onClick={() => window.dispatchEvent(new CustomEvent('viewport:zoom', { detail }))}
              style={{
                background: 'rgba(255,255,255,0.15)', color: 'white',
                border: '1.5px solid rgba(255,255,255,0.4)',
                borderRadius: '0.75rem', padding: '0.45rem 0.7rem',
                cursor: 'pointer', backdropFilter: 'blur(8px)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round">{path}</svg>
            </button>
          ))}
          <button onClick={onCancel} style={{
            background: 'rgba(255,255,255,0.15)', color: 'white',
            border: '1.5px solid rgba(255,255,255,0.4)',
            borderRadius: '0.75rem', padding: '0.5rem 1.25rem',
            fontFamily: "'Figtree', sans-serif", fontWeight: 400, fontSize: '0.875rem',
            cursor: 'pointer', backdropFilter: 'blur(8px)',
          }}>Cancel</button>
          <button onClick={onCapture} style={{
            background: '#b48b31', color: 'white',
            border: 'none',
            borderRadius: '0.75rem', padding: '0.5rem 1.5rem',
            fontFamily: "'Figtree', sans-serif", fontWeight: 400, fontSize: '0.875rem',
            cursor: 'pointer',
          }}>{confirmLabel}</button>
        </div>
      </div>
      <style>{`
        @keyframes captureOverlayIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes captureBannerIn {
          from { opacity: 0; transform: translateY(1.5rem); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </>
  );
}
