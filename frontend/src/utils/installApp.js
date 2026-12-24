/**
 * Lets staff put the ERP on their phone's home screen, where it opens full screen.
 * There is no service worker on purpose: nothing is stored that could keep an old version alive.
 */
const PUBLIC_PAGES = /^\/(track|verify|portal|invoice|payment-details)(\/|$)/;

let promptEvent = null;
const listeners = new Set();
const announce = () => listeners.forEach((listener) => listener());

export function setUpInstall() {
  // Customers open tracking and invoice links on the same site; they must not be offered the staff app.
  if (PUBLIC_PAGES.test(window.location.pathname)) return;
  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = '/manifest.json';
  document.head.appendChild(link);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    promptEvent = event;
    announce();
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    announce();
  });
}

export const isInstalledApp = () => window.matchMedia('(display-mode: standalone)').matches
  || window.navigator.standalone === true;

export const onInstallChange = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const canPromptInstall = () => Boolean(promptEvent);

export async function promptInstall() {
  if (!promptEvent) return;
  const event = promptEvent;
  // The browser accepts each event once.
  promptEvent = null;
  announce();
  await event.prompt();
}
