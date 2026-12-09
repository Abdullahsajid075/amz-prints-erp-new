import { useCallback, useEffect, useRef } from 'react';
import { onDataChanged } from '@/utils/crossTabSync';

const REFRESH_MS = 5000;

export function useLiveRefresh(topic, load) {
  const refresh = useRef(null);

  useEffect(() => {
    let timer;
    let stopped = false;
    let running = false;
    let queued = false;
    let initial = true;

    async function run(immediate = false) {
      if (stopped || document.hidden || navigator.onLine === false) return;
      if (running) {
        queued ||= immediate;
        return;
      }
      window.clearTimeout(timer);
      running = true;
      try {
        await load(!initial);
      } finally {
        initial = false;
        running = false;
        if (!stopped && queued) {
          queued = false;
          void run();
        } else if (!stopped && !document.hidden) {
          timer = window.setTimeout(run, REFRESH_MS);
        }
      }
    }

    const wake = () => {
      if (document.hidden) window.clearTimeout(timer);
      else void run(true);
    };
    refresh.current = wake;
    const unsubscribe = onDataChanged(topic, wake);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    void run();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      refresh.current = null;
    };
  }, [topic, load]);

  return useCallback(() => refresh.current?.(), []);
}
