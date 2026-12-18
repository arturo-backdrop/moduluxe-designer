import React from 'react';
import styles from './BrandFlow.module.css';

const PLACEHOLDER = `{
  "logo": "https://example.com/logo.png",
  "primaryColor": "#0B3C5D",
  "secondaryColor": "#F2A900",
  "companyName": "Your company",
  "tagLine": "Your tagline",
  "heroImages": ["https://example.com/photo1.jpg", "https://example.com/photo2.jpg"]
}`;

// Everything on screen for "Brand your booth": the questions, the loading screen, the reveal controls and the quiet nudge.
// State and actions come from useBrand (src/brand/useBrand.js).
export default function BrandFlow({ b }) {
  const { step } = b;
  return (
    <>
      {b.hint && !step && <div className={styles.hint} role="status">{b.hint}</div>}

      {b.nudge && !step && (
        <div className={styles.nudge} role="status">
          <span>New panels added. Dress them?</span>
          <button type="button" className={styles.nudgeGo} onClick={() => b.reapply()}>Dress them</button>
          <button type="button" className={styles.nudgeX} aria-label="Dismiss" onClick={b.dismissNudge}>×</button>
        </div>
      )}

      {step === 'ask' && (
        <div className={styles.scrim}>
          <section className={styles.card} role="dialog" aria-modal="true" aria-labelledby="brand-ask-title">
            <h1 id="brand-ask-title" className={styles.title}>Is your design finished?</h1>
            <p className={styles.sub}>Brand your booth dresses every empty panel with your logo, colors and photos. It works best once your layout is done.</p>
            <div className={styles.btns}>
              <button type="button" className={styles.primary} onClick={b.askNow}>Brand it now</button>
              <button type="button" className={styles.ghost} onClick={b.close}>I&rsquo;ll finish my design first</button>
            </div>
          </section>
        </div>
      )}

      {step === 'paste' && (
        <div className={styles.scrim}>
          <section className={`${styles.card} ${styles.wide}`} role="dialog" aria-modal="true" aria-labelledby="brand-paste-title">
            <h1 id="brand-paste-title" className={styles.title}>Brand your booth</h1>
            <p className={styles.sub}>Paste your brand details below. Panels that already have your own graphic are never changed.</p>
            <label className={styles.lbl} htmlFor="brand-json">Brand JSON</label>
            <textarea id="brand-json" className={styles.area} value={b.raw} placeholder={PLACEHOLDER} spellCheck={false} rows={10}
              onChange={(e) => b.setRaw(e.target.value)} />
            {b.error && <p className={styles.err} role="alert">{b.error}</p>}
            {b.notices.length > 0 && <ul className={styles.notes} role="status">{b.notices.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            <p className={styles.fine}>Image addresses must be direct links that other websites may use. <button type="button" className={styles.link} onClick={b.useSample}>Fill in a sample</button></p>
            <div className={styles.btns}>
              <button type="button" className={styles.primary} disabled={!b.raw.trim()} onClick={() => b.submit(b.raw)}>Brand my booth</button>
              <button type="button" className={styles.ghost} onClick={b.close}>Cancel</button>
            </div>
          </section>
        </div>
      )}

      {step === 'loading' && (
        <div className={`${styles.scrim} ${styles.solid}`} role="status" aria-live="polite">
          <div className={styles.loader}>
            <div className={styles.spin} aria-hidden="true" />
            <h1 className={styles.title}>Preparing your brand&hellip;</h1>
            <p className={styles.sub}>Loading your logo and photos and getting every panel ready.</p>
          </div>
        </div>
      )}

      {(step === 'reveal' || step === 'done') && (
        <>
          {step === 'reveal' && <div className={styles.lock} aria-hidden="true" />}
          <div className={styles.bar} role="group" aria-label="Brand reveal">
            {step === 'reveal' ? (
              <button type="button" className={styles.pill} onClick={b.skip}>Skip</button>
            ) : (
              <>
                <button type="button" className={styles.pill} onClick={b.replay}>Replay</button>
                <button type="button" className={styles.pill} onClick={b.startOver}>Start over</button>
                <button type="button" className={`${styles.pill} ${styles.keep}`} onClick={b.keep}>Keep it</button>
              </>
            )}
          </div>
          {step === 'done' && b.notices.length > 0 && (
            <div className={styles.toast} role="status"><b>Heads up</b><ul>{b.notices.map((n, i) => <li key={i}>{n}</li>)}</ul></div>
          )}
        </>
      )}
    </>
  );
}
