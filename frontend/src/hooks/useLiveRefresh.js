import { useCallback, useEffect, useRef } from 'react';
import { onDataChanged } from '@/utils/crossTabSync';
import { ordersAPI } from '@/services/api';
import { tokenStorage } from '@/services/tokenStorage';

const snapshots = new Map();
const SERVER_CACHE_MS = 5200;

export function getLiveSnapshot(key) {
  const entry = snapshots.get(key);
  return entry?.token === tokenStorage.getToken() ? entry : undefined;
}

export function saveLiveSnapshot(key, value, token) {
  if (token !== tokenStorage.getToken()) return;
  snapshots.set(key, { token, value, revision: getLiveSnapshot(key)?.revision });
}

export function useLiveRefresh(topic, load, intervalMs, key) {
  const refresh = useRef(null);

  useEffect(() => {
    let timer;
    let stopped = false;
    let running = false;
    let queued = false;
    let dirty = false;
    let revisionObservedAt;

    async function run(immediate = false) {
      if (stopped || document.hidden) return;
      if (running) {
        queued ||= immediate;
        return;
      }
      window.clearTimeout(timer);
      running = true;
      try {
        const cached = getLiveSnapshot(key);
        const token = tokenStorage.getToken();
        // Nothing on screen yet: load right away. The next poll records the revision.
        const response = cached ? await ordersAPI.getRevision().catch(() => null) : null;
        if (stopped || token !== tokenStorage.getToken()) return;
        const revision = response?.data?.revision;
        if (!dirty && cached && revision == null) return;
        if (!dirty && cached && revision === cached.revision && revision != null) {
          revisionObservedAt = undefined;
          return;
        }
        if (!dirty && cached && revision != null && cached.revision != null) {
          revisionObservedAt ??= Date.now();
          if (Date.now() - revisionObservedAt < SERVER_CACHE_MS) return;
        }
        const force = dirty;
        dirty = false;
        if (await load(Boolean(cached) && !force)) {
          const next = getLiveSnapshot(key);
          if (!stopped && next && token === next.token) next.revision = revision;
        }
        revisionObservedAt = undefined;
      } finally {
        running = false;
        if (!stopped && queued) {
          queued = false;
          void run();
        } else if (!stopped && !document.hidden) {
          timer = window.setTimeout(run, intervalMs);
        }
      }
    }

    const wake = () => {
      if (document.hidden) window.clearTimeout(timer);
      else void run(true);
    };
    const invalidate = () => { dirty = true; wake(); };
    refresh.current = invalidate;
    const unsubscribe = onDataChanged(topic, invalidate);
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
  }, [topic, load, intervalMs, key]);

  return useCallback(() => refresh.current?.(), []);
}
