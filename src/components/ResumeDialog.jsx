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
        <ul className={styles.list}>
          {recents.map((r) => (
            <li key={r.id}>
              <button type="button" className={styles.item} onClick={() => onContinue(r.id)}>
                <span className={styles.name}>{r.name}</span>
                <span className={styles.meta}>{r.count} item{r.count === 1 ? '' : 's'} · {ago(r.savedAt)}</span>
                <span className={styles.go}>Continue &rarr;</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.newBtn} onClick={onNew}>Start a new design</button>
        <p className={styles.note}>Warning: your designs and graphics are saved only in this browser on this computer, not in the cloud. If you clear your browser cache or site data, they will be deleted, and they will not appear in another browser or device.</p>
      </section>
    </div>
  );
}
