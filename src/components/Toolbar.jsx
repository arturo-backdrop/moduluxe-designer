import React from 'react';
import styles from './Toolbar.module.css';
import { UNIT_KEYS, UNITS } from '../units.js';

const DRAW_TOOLS = [
  {
    id: 'wall',
    label: 'Wall',
    tooltip: 'Click on the floor to start drawing a wall, right click to stop.',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="3" y="3" width="18" height="18" rx="1"/>
      </svg>
    ),
  },
  {
    id: 'column',
    label: 'Column',
    tooltip: 'Click anywhere on the floor to place a column.',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="8" y="2" width="8" height="20" rx="1"/>
      </svg>
    ),
  },
  {
    id: 'door',
    label: 'Door',
    tooltip: 'Click on the bottom of any wall to insert a door opening.',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="3" y="2" width="13" height="20" rx="1"/>
        <circle cx="14" cy="12" r="1" fill="currentColor"/>
      </svg>
    ),
  },
];

export default function Toolbar({ mode, activeTool, onToolChange, units, onUnitsChange, onModeChange, onScreenshot, onClearGraphics, onBrand }) {
  const activeDrawTool = DRAW_TOOLS.find(t => t.id === activeTool);

  return (
    <div className={styles.toolbarStack}>

      {/* Hints — always visible */}
      <div className={styles.hintRow}>
        <div className={styles.cameraHint}>Orbit: left click · Pan: right click</div>
        {mode === 'place' && (
          <div className={styles.cameraHint}>Select: left click · Settings: right click</div>
        )}

      </div>

      {/* Draw tools pill — only in draw mode */}
      {mode === 'draw' && (
        <>
          {/* Tooltip */}
          {activeDrawTool && (
            <div className={styles.tooltip}>
              {activeDrawTool.tooltip}
            </div>
          )}

          <div className={styles.drawPill}>
            {DRAW_TOOLS.map((tool, i) => (
              <React.Fragment key={tool.id}>
                {i > 0 && <div className={styles.divider} />}
                <button
                  className={`${styles.toolBtn} ${activeTool === tool.id ? styles.toolBtnActive : ''}`}
                  onClick={() => onToolChange(tool.id)}
                  title={tool.label}
                >
                  <span className={styles.toolIcon}>{tool.icon}</span>
                  <span className={styles.toolLabel}>{tool.label}</span>
                </button>
              </React.Fragment>
            ))}
          </div>
        </>
      )}

      {/* Main pill — always visible */}
      <div className={styles.toolbar}>
        {/* Select */}
        <button
          className={`${styles.toolBtn} ${activeTool === 'select' ? styles.toolBtnActive : ''}`}
          onClick={() => onToolChange('select')}
          title="Select"
        >
          <span className={styles.toolIcon}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 3l14 9-7 1-4 6z"/>
            </svg>
          </span>
          <span className={styles.toolLabel}>Select</span>
        </button>

        {/* Units — only in place mode */}
        {mode === 'place' && (
          <>
            <div className={styles.divider} />
            <div className={styles.unitsGroup}>
              {UNIT_KEYS.map(u => (
                <button
                  key={u}
                  className={`${styles.unitBtn} ${units === u ? styles.unitBtnActive : ''}`}
                  onClick={() => onUnitsChange(u)}
                >
                  {UNITS[u].label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Zoom */}
        <div className={styles.divider} />
        <button className={styles.toolBtn} title="Zoom in"
          onClick={() => window.dispatchEvent(new CustomEvent('viewport:zoom', { detail: 1 }))}>
          <span className={styles.toolIcon}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              <line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>
            </svg>
          </span>
          <span className={styles.toolLabel}>+</span>
        </button>
        <button className={styles.toolBtn} title="Zoom out"
          onClick={() => window.dispatchEvent(new CustomEvent('viewport:zoom', { detail: -1 }))}>
          <span className={styles.toolIcon}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              <line x1="8" y1="11" x2="14" y2="11"/>
            </svg>
          </span>
          <span className={styles.toolLabel}>-</span>
        </button>

        {/* Screenshot */}
        {onScreenshot && (
          <>
            <div className={styles.divider} />
            <button className={styles.toolBtn} title="Take a screenshot" aria-label="Take a screenshot" onClick={onScreenshot}>
              <span className={styles.toolIcon}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                  <circle cx="12" cy="13" r="4"/>
                </svg>
              </span>
            </button>
          </>
        )}

        {/* Clear graphics — only when the design has some */}
        {onClearGraphics && (
          <>
            <div className={styles.divider} />
            <button className={styles.toolBtn} title="Clear graphics (leave every panel white)" aria-label="Clear graphics" onClick={onClearGraphics}>
              <span className={styles.toolIcon}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2"/>
                  <circle cx="9" cy="9" r="1.5"/>
                  <path d="M21 15l-5-5L5 21"/>
                </svg>
              </span>
              <span className={styles.toolLabel}>Clear graphics</span>
            </button>
          </>
        )}

        {/* Brand your booth — dresses the empty surfaces with the customer's brand */}
        {onBrand && (
          <>
            <div className={styles.divider} />
            <button className={styles.toolBtn} title="Dress your booth with your logo, colors and photos" aria-label="Brand your booth" onClick={onBrand}>
              <span className={styles.toolIcon}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>
                  <path d="M19 15l.7 1.8L21.5 17.5l-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>
                </svg>
              </span>
              <span className={styles.toolLabel}>Brand your booth</span>
            </button>
          </>
        )}
      </div>



    </div>
  );
}
