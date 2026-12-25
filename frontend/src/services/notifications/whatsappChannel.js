/**
 * WhatsApp channel — opens Desktop / Mobile app chat (not web.whatsapp.com).
 * Opens ONCE only (duplicate open was pasting the message twice).
 *
 * Computers go straight to the app with no browser page. A web page cannot see
 * whether the app is installed, so each computer is asked once if it opened; "No"
 * switches it to the browser page. Phones always use the web link, which opens the app.
 */

import { openAppLink } from '@/utils/unsaved';
import { toast } from 'sonner';
import { registerChannel } from './channels';
import { MAX_APP_URL, isPhoneOrTablet, readWhatsAppChoice, saveWhatsAppChoice } from '@/utils/whatsappLaunch';
import { MAX_MESSAGE } from '@/utils/whatsappMessages';

const TOAST_ID = 'whatsapp-open';
const APP_WAIT_MS = 2500;

function deviceStorage() {
  try { return window.localStorage; } catch { return null; }
}

function opensAppDirectly() {
  return !isPhoneOrTablet(navigator) && readWhatsAppChoice(deviceStorage()) !== 'browser';
}

/** Forget this computer's answer, so the next message tries the app and asks again. */
export function resetWhatsAppChoice() {
  saveWhatsAppChoice(deviceStorage(), '');
}

export function normalizeWhatsAppPhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 10) digits = `92${digits}`;
  else if (digits.startsWith('0') && digits.length === 11) digits = `92${digits.slice(1)}`;
  else if (digits.startsWith('920') && digits.length === 13) digits = `92${digits.slice(3)}`;
  return digits;
}

function clipWhatsAppText(text) {
  const raw = String(text || '');
  if (raw.length <= MAX_MESSAGE + 50) return raw;
  return `${raw.slice(0, MAX_MESSAGE)}…\n\nPlease contact us for full details.`;
}

/** Prefer native app; never send users to web.whatsapp.com */
export function buildWhatsAppAppUrl(phone, text) {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return null;
  const q = encodeURIComponent(clipWhatsAppText(text));
  return {
    app: `whatsapp://send?phone=${normalized}&text=${q}`,
    deepLink: `https://api.whatsapp.com/send?phone=${normalized}&text=${q}`,
    waMe: `https://wa.me/${normalized}?text=${q}`,
    phone: normalized,
  };
}

/**
 * Call synchronously inside a click handler so the tab survives later awaits.
 * Returns null when no tab is needed because the app opens directly.
 */
export function openBlankWhatsAppTab() {
  if (typeof window === 'undefined' || opensAppDirectly()) return null;
  try {
    const w = window.open('about:blank', '_blank');
    if (w && !w.closed) return w;
  } catch {
    /* ignore */
  }
  return null;
}

function copyText(text) {
  try {
    if (navigator?.clipboard?.writeText) navigator.clipboard.writeText(clipWhatsAppText(text));
  } catch {
    /* ignore */
  }
}

function navigateWindow(win, href) {
  if (!win || win.closed) return false;
  try {
    win.location.replace(href);
    try { win.focus(); } catch { /* ignore */ }
    return true;
  } catch {
    try {
      win.location.href = href;
      try { win.focus(); } catch { /* ignore */ }
      return true;
    } catch {
      return false;
    }
  }
}

let launchFrame = null;
let launchTimer = 0;

function openInBrowser(urls) {
  window.open(urls.deepLink, '_blank');
}

/** Launch the installed app from a hidden frame: no tab opens and the ERP page stays put. */
function launchApp(urls) {
  let leftPage = false;
  const onBlur = () => { leftPage = true; };
  window.addEventListener('blur', onBlur, { once: true });

  launchFrame?.remove();
  launchFrame = document.createElement('iframe');
  launchFrame.hidden = true;
  launchFrame.src = urls.app;
  document.body.appendChild(launchFrame);

  clearTimeout(launchTimer);
  launchTimer = setTimeout(() => {
    window.removeEventListener('blur', onBlur);
    if (readWhatsAppChoice(deviceStorage()) !== 'app') {
      toast('Did WhatsApp open?', {
        id: TOAST_ID,
        description: 'Asked once on this computer.',
        duration: Infinity,
        action: { label: 'Yes', onClick: () => saveWhatsAppChoice(deviceStorage(), 'app') },
        cancel: {
          label: 'No, use browser',
          onClick: () => {
            saveWhatsAppChoice(deviceStorage(), 'browser');
            openInBrowser(urls);
          },
        },
      });
    } else if (!leftPage && document.hasFocus()) {
      toast.error('WhatsApp did not open', {
        id: TOAST_ID,
        duration: 20000,
        action: {
          label: 'Open in browser',
          onClick: () => {
            resetWhatsAppChoice();
            openInBrowser(urls);
          },
        },
      });
    }
  }, APP_WAIT_MS);
}

/**
 * Open customer chat in WhatsApp Desktop (if installed) or Mobile app.
 * User only needs to tap Send.
 * @param {string} phone
 * @param {string} text
 * @param {{ pendingWindow?: Window|null, skipCopy?: boolean }} [opts]
 */
export function openWhatsAppChat(phone, text, opts = {}) {
  const urls = buildWhatsAppAppUrl(phone, text);
  if (!urls) {
    if (opts.pendingWindow && !opts.pendingWindow.closed) {
      try { opts.pendingWindow.close(); } catch { /* ignore */ }
    }
    return { ok: false, reason: 'missing_phone' };
  }

  if (opts.copy === true) copyText(text);

  const direct = opensAppDirectly();
  if (direct && urls.app.length <= MAX_APP_URL) {
    if (opts.pendingWindow && !opts.pendingWindow.closed) opts.pendingWindow.close();
    launchApp(urls);
    return { ok: true, phone: urls.phone, channel: 'whatsapp' };
  }

  if (opts.pendingWindow && !opts.pendingWindow.closed) {
    if (navigateWindow(opts.pendingWindow, urls.deepLink) || navigateWindow(opts.pendingWindow, urls.waMe)) {
      return { ok: true, phone: urls.phone, channel: 'whatsapp' };
    }
  }

  try {
    const opened = window.open(urls.deepLink, '_blank');
    if (opened) {
      return { ok: true, phone: urls.phone, channel: 'whatsapp' };
    }
  } catch {
    /* ignore */
  }

  try {
    const opened = window.open(urls.waMe, '_blank');
    if (opened) {
      return { ok: true, phone: urls.phone, channel: 'whatsapp' };
    }
  } catch {
    /* ignore */
  }

  if (direct) {
    // Popup blocked: a fresh click may open it, and the ERP page is not replaced.
    // Shown after the caller's own toast, which would otherwise cover the button.
    setTimeout(() => toast('Message is ready', {
      id: TOAST_ID,
      duration: 20000,
      action: { label: 'Open WhatsApp', onClick: () => openInBrowser(urls) },
    }), 300);
    return { ok: true, phone: urls.phone, channel: 'whatsapp', weak: true };
  }

  try {
    openAppLink(urls.deepLink);
    return { ok: true, phone: urls.phone, channel: 'whatsapp', weak: true };
  } catch {
    /* ignore */
  }

  return { ok: false, reason: 'popup_blocked', phone: urls.phone };
}

const whatsappChannel = {
  id: 'whatsapp',
  label: 'WhatsApp',
  async send(payload) {
    const phone = payload.phone || payload.order?.customerPhone;
    const text = payload.text || payload.message || '';
    if (!phone) return { ok: false, reason: 'missing_phone' };
    if (!text) return { ok: false, reason: 'missing_text' };
    return openWhatsAppChat(phone, text, { pendingWindow: payload.pendingWindow || null });
  },
};

registerChannel(whatsappChannel);

export default whatsappChannel;
