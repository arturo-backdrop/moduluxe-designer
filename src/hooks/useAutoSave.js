import { useEffect, useRef } from 'react';
import { isQuotaError, reportStorageFull } from '../storageNotice.js';
import { clearSavedImages } from '../three/graphics/index.js';

// Designs are stored per browser tab session:
//  - every tab has its own id (sessionStorage), so a refresh keeps that tab's design without asking
//  - a new tab has no id, so the app offers the recent designs (or a new one)
// Everything stays in this browser (localStorage); nothing is sent to a server.
const LEGACY_KEY  = 'moduluxe_project';
const INDEX_KEY   = 'moduluxe_recent';
const TAB_KEY     = 'moduluxe_tab_id';
const KEY = (id)  => `moduluxe_project_${id}`;
const DEBOUNCE_MS = 1500;
const MAX_RECENT  = 6;

const readJson = (k) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : null; } catch (e) { return null; } };
const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

let activeId = null;
try { activeId = sessionStorage.getItem(TAB_KEY); } catch (e) { /* storage blocked */ }

export function getActiveId() { return activeId; }
export function setActiveId(id) {
  activeId = id;
  try { if (id) sessionStorage.setItem(TAB_KEY, id); else sessionStorage.removeItem(TAB_KEY); } catch (e) { /* storage blocked */ }
}
export function startNewSession() { setActiveId(newId()); return activeId; }

function writeIndex(list) { try { localStorage.setItem(INDEX_KEY, JSON.stringify(list)); } catch (e) { if (isQuotaError(e)) reportStorageFull(); } }

/** Recent designs, newest first. Also moves the old single-slot save into the list once. */
export function getRecents() {
  let list = readJson(INDEX_KEY);
  if (!Array.isArray(list)) list = [];
  const legacy = localStorage.getItem(LEGACY_KEY);
  if (legacy) {
    try {
      const d = JSON.parse(legacy), id = newId();
      if (d && (d.floorSize || (d.sceneItems && d.sceneItems.length))) {
        localStorage.setItem(KEY(id), legacy);
        list.push({ id, name: d.projectName || 'My Booth Design', savedAt: Date.now(), count: (d.sceneItems || []).length });
      }
    } catch (e) { /* unreadable */ }
    localStorage.removeItem(LEGACY_KEY);
    writeIndex(list);
  }
  list = list.filter((e) => localStorage.getItem(KEY(e.id)));
  return list.sort((a, b) => b.savedAt - a.savedAt);
}

export function useAutoSave(state, getThumb) {
  const timerRef = useRef(null);
  useEffect(() => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      const id = activeId;
      if (!id) return;                                   // still choosing which design to open
      const items = state.sceneItems || [];
      if (!state.floorSize && !items.length) return;     // nothing worth keeping yet
      let thumb = null;
      try { thumb = items.length && getThumb ? await getThumb() : null; } catch (e) { /* no thumbnail */ }
      try {
        localStorage.setItem(KEY(id), JSON.stringify(state));
        const old = (readJson(INDEX_KEY) || []).find((e) => e.id === id);
        let list = (readJson(INDEX_KEY) || []).filter((e) => e.id !== id);
        list.unshift({ id, name: state.projectName || 'My Booth Design', savedAt: Date.now(), count: items.length, thumb: thumb || (old && old.thumb) || undefined });
        const dropped = list.slice(MAX_RECENT);
        dropped.forEach((e) => localStorage.removeItem(KEY(e.id)));
        writeIndex(list.slice(0, MAX_RECENT));
        // images of designs that fell off the list are no longer used by anything: free their IndexedDB space
        if (dropped.length) clearSavedImages(allSavedImageIds());
      } catch (e) {
        console.warn('AutoSave failed:', e);
        if (isQuotaError(e)) reportStorageFull();
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timerRef.current);
  }, [state]);
}

export function loadSavedProject() {
  return activeId ? readJson(KEY(activeId)) : null;
}

/** Forget this tab's design (New). */
export function clearSavedProject() {
  if (!activeId) return;
  localStorage.removeItem(KEY(activeId));
  writeIndex((readJson(INDEX_KEY) || []).filter((e) => e.id !== activeId));
}

/** Delete one saved design from the list, plus the images no other saved design uses. */
export function deleteSavedDesign(id) {
  try { localStorage.removeItem(KEY(id)); } catch (e) { /* storage blocked */ }
  writeIndex((readJson(INDEX_KEY) || []).filter((e) => e.id !== id));
  clearSavedImages(allSavedImageIds());
}

/** Image ids used or uploaded by every saved design, so shared graphics are not deleted by mistake. */
export function allSavedImageIds() {
  const used = new Set();
  for (const e of readJson(INDEX_KEY) || []) {
    const d = readJson(KEY(e.id));
    ((d && d.gfxLibrary) || []).forEach((id) => used.add(id));      // uploaded in that design, even if no panel shows it now
    ((d && d.sceneItems) || []).forEach((i) => { if (i.gfx) for (const f of Object.keys(i.gfx)) if (i.gfx[f] && i.gfx[f].img) used.add(i.gfx[f].img); });
  }
  return used;
}
