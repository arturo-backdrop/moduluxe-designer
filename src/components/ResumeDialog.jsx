import React, { useState } from 'react';
import styles from './ResumeDialog.module.css';

const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

// Shown only when a NEW tab opens and there are saved designs in this browser.
export default function ResumeDialog({ recents, onContinue, onNew, onDelete }) {
  const [confirmId, setConfirmId] = useState(null);
  return (
    <div className={styles.wrap}>
      <section className={styles.card} role="dialog" aria-modal="true" aria-labelledby="resume-title">
        <h1 id="resume-title" className={styles.title}>Welcome back</h1>
        <p className={styles.sub}>Pick up a design you started, or begin a new one.</p>
        <p className={styles.warn}><b>Warning:</b> Designs are saved only in this browser on this device, not in the cloud. Only your 6 most recent designs are kept; you can delete the ones you no longer need. Clearing your browser data or using another device will not bring them back.</p>
        <ul className={styles.list}>
          {recents.map((r) => (
            <li key={r.id} className={styles.li}>
              <button type="button" className={styles.item} onClick={() => onContinue(r.id)}>
                <span className={styles.thumb}>{r.thumb ? <img src={r.thumb} alt="" /> : <span className={styles.noThumb}>No preview</span>}</span>
                <span className={styles.name}>{r.name}</span>
                <span className={styles.meta}>{ago(r.savedAt)}</span>
                <span className={styles.go}>Continue &rarr;</span>
              </button>
              <button type="button" className={styles.del} aria-label={`Delete ${r.name}`} title="Delete this design" onClick={() => setConfirmId(r.id)}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg>
              </button>
              {confirmId === r.id && (
                <div className={styles.confirm} role="alertdialog" aria-label="Confirm delete">
                  <p>Delete &ldquo;{r.name}&rdquo;? This can&rsquo;t be undone.</p>
                  <div className={styles.confirmBtns}>
                    <button type="button" className={styles.yes} onClick={() => { setConfirmId(null); onDelete(r.id); }}>Delete</button>
                    <button type="button" className={styles.no} onClick={() => setConfirmId(null)}>Cancel</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
        <button type="button" className={styles.newBtn} onClick={onNew}>Start a new design</button>
      </section>
    </div>
  );
}
