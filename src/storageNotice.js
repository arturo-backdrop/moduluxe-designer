// Tells the UI that the browser refused to save (storage full). Saving code calls reportStorageFull(); App shows the message.
export const STORAGE_FULL_EVENT = 'moduluxe:storage-full';
export const STORAGE_FULL_TEXT = "Couldn't save — browser storage is full. Your latest changes are not being saved.";

export function isQuotaError(e) {
  return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014 || /quota/i.test(String(e.message || '')));
}
export function reportStorageFull() {
  try { window.dispatchEvent(new CustomEvent(STORAGE_FULL_EVENT)); } catch (e) { /* no window */ }
}
