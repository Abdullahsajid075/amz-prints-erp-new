import { useEffect, useState } from 'react';
import { hasNewVersion } from '@/utils/appVersion';

const CHECK_EVERY_MS = 10 * 60 * 1000;

/**
 * An app on the home screen can stay open for days, so it looks for a new release itself:
 * when it comes back to the front, and at most once in ten minutes. Reads one small page
 * of the website, never the database.
 */
export function useNewVersion() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (ready) return undefined;
    let last = Date.now();
    let stopped = false;
    const check = () => {
      if (document.hidden || Date.now() - last < CHECK_EVERY_MS) return;
      last = Date.now();
      hasNewVersion().then((found) => { if (found && !stopped) setReady(true); }).catch(() => {});
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [ready]);

  return ready;
}
