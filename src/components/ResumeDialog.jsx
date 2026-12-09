import React from 'react';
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
export default function ResumeDialog({ recents, onContinue, onNew }) {
  return (
    <div className={styles.wrap}>
      <section className={styles.card} role="dialog" aria-modal="true" aria-labelledby="resume-title">
        <h1 id="resume-title" className={styles.title}>Welcome back</h1>
        <p className={styles.sub}>Pick up a design you started, or begin a new one.</p>
        <p className={styles.warn}><b>Warning:</b> Designs are saved only in this browser on this device, not in the cloud. Only your 6 most recent designs are kept. Clearing your browser data or using another device will not bring them back.</p>
        <ul className={styles.list}>
          {recents.map((r) => (
            <li key={r.id}>
              <button type="button" className={styles.item} onClick={() => onContinue(r.id)}>
                <span className={styles.thumb}>{r.thumb ? <img src={r.thumb} alt="" /> : <span className={styles.noThumb}>No preview</span>}</span>
                <span className={styles.name}>{r.name}</span>
                <span className={styles.meta}>{r.count} item{r.count === 1 ? '' : 's'} · {ago(r.savedAt)}</span>
                <span className={styles.go}>Continue &rarr;</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.newBtn} onClick={onNew}>Start a new design</button>
      </section>
    </div>
  );
}
