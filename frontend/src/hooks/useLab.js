import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { labAPI } from '@/services/api';
import { tokenStorage } from '@/services/tokenStorage';
import { onDataChanged } from '@/utils/crossTabSync';

const POLL_MS = 120_000;
const COUNTS_MS = 30_000;
const listeners = new Set();
let shared = { at: 0, token: '', request: null };

/** The menu and the lab screens show the same numbers, so they share one request. */
function readCounts(fresh) {
  const token = tokenStorage.getToken();
  if (fresh || !shared.request || shared.token !== token || Date.now() - shared.at > COUNTS_MS) {
    shared = { at: Date.now(), token, request: labAPI.counts().then((res) => res.data) };
    shared.request.catch(() => { shared.request = null; });
  }
  return shared.request;
}

/** Call after a change to a job or a task, so the numbers in the menu follow. */
export const labChanged = () => {
  readCounts(true);
  listeners.forEach((listener) => listener());
};

/** Open work beside the menu entries: { jobs, tasks }. */
export function useLabCounts() {
  const { pathname } = useLocation();
  const [counts, setCounts] = useState({ jobs: 0, tasks: 0 });
  useEffect(() => {
    let cancelled = false;
    const load = () => readCounts().then((next) => { if (!cancelled) setCounts(next); }).catch(() => {});
    load();
    listeners.add(load);
    return () => { cancelled = true; listeners.delete(load); };
  }, [pathname]);
  return counts;
}

/** Loads now, every two minutes while the page is looked at, on return to it, and when another tab saves an order. */
export function useLabData(request) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const turn = latest.current += 1;
    try {
      const res = await request();
      if (turn !== latest.current) return;
      setData(res.data);
      setError('');
    } catch (err) {
      if (turn === latest.current) setError(err?.response?.data?.message || 'Could not load. Check the internet and try again.');
    }
  }, [request]);

  useEffect(() => {
    const look = () => { if (!document.hidden) void reload(); };
    void reload();
    const timer = window.setInterval(look, POLL_MS);
    const unsubscribe = onDataChanged('orders', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      latest.current += 1;
      window.clearInterval(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', look);
    };
  }, [reload]);

  return { data, setData, error, reload };
}
