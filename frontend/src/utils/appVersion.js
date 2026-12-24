const SCRIPT = /<script[^>]+type="module"[^>]+src="([^"]+)"/;

/** The main script's address changes with every release, so it tells versions apart. */
export const scriptInPage = (html) => SCRIPT.exec(html)?.[1] || '';

/** True when the site now serves a different release than the one running here. */
export async function hasNewVersion() {
  const running = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  const response = await fetch('/index.html', { cache: 'no-store' });
  if (!response.ok || !running) return false;
  const latest = scriptInPage(await response.text());
  return Boolean(latest) && latest !== running;
}
