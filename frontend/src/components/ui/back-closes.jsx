import { useEffect } from 'react';
import { PHONE_QUERY } from '@/hooks/useIsPhone';

/**
 * On a phone, the back button or gesture closes the window this sits in, as in an app,
 * instead of leaving the screen behind it. Browsers without CloseWatcher keep their own behaviour.
 */
export default function BackCloses() {
  useEffect(() => {
    if (!('CloseWatcher' in window) || !window.matchMedia(PHONE_QUERY).matches) return undefined;
    let watcher;
    let timer;
    const watch = () => {
      watcher = new window.CloseWatcher();
      watcher.onclose = () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        // Still open, because the window refused to close: catch the next back press too.
        timer = window.setTimeout(watch, 500);
      };
    };
    watch();
    return () => {
      window.clearTimeout(timer);
      watcher.destroy();
    };
  }, []);
  return null;
}
