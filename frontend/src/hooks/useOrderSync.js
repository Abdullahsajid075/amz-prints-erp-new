import { useCallback, useEffect, useRef, useState } from 'react';
import { ordersAPI } from '@/services/api';
import { onDataChanged } from '@/utils/crossTabSync';

const POLL_MS = 5000;
const RETRY_MAX_MS = 60000;

/**
 * Check only while visible. Polls are serialized so a late response cannot
 * overwrite a more recent list. Returning to the page checks immediately.
 */
export function useOrderSync(onUpdate, { enabled = true, revisionOnly = false, onError } = {}) {
  const handlers = useRef({ onUpdate, onError });
  const requestNow = useRef(null);
  useEffect(() => { handlers.current = { onUpdate, onError }; }, [onUpdate, onError]);

  useEffect(() => {
    if (!enabled) return undefined;
    let revision;
    let timer;
    let running = false;
    let stopped = false;
    let retryDelay = POLL_MS;
    let legacy = false;

    const schedule = () => {
      if (!stopped && !document.hidden && navigator.onLine !== false) {
        timer = window.setTimeout(check, retryDelay);
      }
    };

    async function check(force = false) {
      window.clearTimeout(timer);
      if (running || stopped || (!force && document.hidden) || navigator.onLine === false) return;
      running = true;
      try {
        let data;
        try {
          ({ data } = revisionOnly ? await ordersAPI.getRevision() : await ordersAPI.sync(revision));
          if (typeof data?.revision !== 'string') data = null;
        } catch (error) {
          if (error?.response?.status !== 404) throw error;
          data = null;
        }
        if (stopped) return;
        if (data) {
          if (revision !== data.revision || data.reset) {
            await handlers.current.onUpdate(data, revision === undefined);
            revision = data.revision;
          }
          legacy = false;
          retryDelay = POLL_MS;
        } else {
          if (!legacy || force) await handlers.current.onUpdate(null, !legacy);
          legacy = true;
          revision = undefined;
          retryDelay = RETRY_MAX_MS;
        }
      } catch (error) {
        if (!stopped && revision === undefined && retryDelay === POLL_MS) {
          handlers.current.onError?.(error);
        }
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
      } finally {
        running = false;
        schedule();
      }
    }

    const wake = () => {
      if (!document.hidden) void check();
      else window.clearTimeout(timer);
    };
    requestNow.current = () => check(true);
    const unsubscribe = onDataChanged('orders', () => {
      if (!document.hidden) void check(true);
    });
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('offline', wake);
    void check();

    return () => {
      stopped = true;
      requestNow.current = null;
      window.clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', wake);
    };
  }, [enabled, revisionOnly]);

  return useCallback(() => requestNow.current?.(), []);
}

export function useLiveOrders(enabled) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(enabled);
  const [revision, setRevision] = useState(undefined);
  const [error, setError] = useState(null);

  const onUpdate = useCallback(async (change) => {
    if (!change) {
      const res = await ordersAPI.getAll();
      setOrders(Array.isArray(res.data) ? res.data : []);
    } else if (change.reset) {
      setOrders(change.orders);
    } else if (change.orders.length || change.removed.length) {
      setOrders((previous) => {
        const byId = new Map(previous.map((order) => [String(order.id), order]));
        change.removed.forEach((id) => byId.delete(String(id)));
        change.orders.forEach((order) => byId.set(String(order.id), order));
        return [...byId.values()].sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );
      });
    }
    setRevision(change?.revision ?? null);
    setError(null);
    setLoading(false);
  }, []);

  const refresh = useOrderSync(onUpdate, {
    enabled,
    onError: (error) => {
      setLoading(false);
      setError(error);
    },
  });

  return { orders, setOrders, loading, revision, error, refresh, enabled };
}
