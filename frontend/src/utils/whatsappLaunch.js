/** Which way this device opens WhatsApp: straight in the app, or through a browser page. */

const STORE_KEY = 'amz_whatsapp_open';
const BROWSER_CHOICE_MS = 7 * 24 * 60 * 60 * 1000;

/** Chrome and Edge do not launch app links longer than 2048 characters. */
export const MAX_APP_URL = 2000;

/** Phones and tablets open the app from the web link by themselves. */
export function isPhoneOrTablet({ userAgent = '', maxTouchPoints = 0 } = {}) {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return true;
  // iPads and Android browsers in "desktop site" mode call themselves Mac or Linux.
  return maxTouchPoints > 1 && !/Windows/i.test(userAgent);
}

/** 'app' | 'browser' | '' (not answered yet). A browser answer expires, so the app is tried again. */
export function readWhatsAppChoice(storage, now = Date.now()) {
  try {
    const saved = JSON.parse(storage.getItem(STORE_KEY) || 'null');
    if (saved?.way === 'app') return 'app';
    if (saved?.way === 'browser' && now - Number(saved.at) < BROWSER_CHOICE_MS) return 'browser';
  } catch {
    /* storage blocked or damaged */
  }
  return '';
}

export function saveWhatsAppChoice(storage, way, now = Date.now()) {
  try {
    if (way) storage.setItem(STORE_KEY, JSON.stringify({ way, at: now }));
    else storage.removeItem(STORE_KEY);
  } catch {
    /* storage blocked: ask again next time */
  }
}
