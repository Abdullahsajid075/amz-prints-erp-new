import { notifyDataChanged } from '@/utils/crossTabSync';
import { tokenStorage } from './tokenStorage';

const GAS_API_BASE_URL = process.env.REACT_APP_GAS_API_URL || '';

if (!GAS_API_BASE_URL) {
  throw new Error(
    'REACT_APP_GAS_API_URL is required. Set it in frontend/.env or Vercel environment variables.'
  );
}

/** In-memory GET cache — avoids repeat GAS round-trips while navigating. */
const getCache = new Map();
const GET_CACHE_TTL_MS = 120000;

/** Soft logout callback (AuthContext). Never hard-reload the page. */
let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null;
}

function cacheGet(key) {
  const hit = getCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > GET_CACHE_TTL_MS) {
    getCache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  getCache.set(key, { at: Date.now(), value });
}

export function clearGasCache() {
  getCache.clear();
}

function stripStatus(payload) {
  if (!payload || typeof payload !== 'object' || payload._status === undefined) {
    return payload;
  }
  const { _status, ...rest } = payload;
  return rest;
}

function isLoginPath() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname || '';
  return path === '/login' || path.endsWith('/login') || /\/login\/?$/.test(path);
}

function handleUnauthorized(path) {
  const apiPath = path.startsWith('/') ? path : `/${path}`;

  // Never treat public/login API failures as session expiry
  if (apiPath === '/auth/login' || apiPath.startsWith('/public/')) {
    return;
  }

  // On login page: ignore completely (no state thrash, no navigation)
  if (isLoginPath()) {
    return;
  }

  tokenStorage.clear();
  getCache.clear();

  // Soft logout only — never hard-reload
  if (unauthorizedHandler) {
    try {
      unauthorizedHandler();
    } catch {
      /* ignore */
    }
  }
}

async function fetchOnce(url, init) {
  let response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    throw {
      code: 'ERR_NETWORK',
      message: error.message || 'Network Error',
      response: { data: { message: 'Unable to reach Hostinger API / Supabase. Check REACT_APP_GAS_API_URL.' } },
    };
  }

  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    const preview = String(text || '').slice(0, 120).replace(/\s+/g, ' ');
    const isGoogleHtml = /<!DOCTYPE html|/i.test(text) || /unable to open the file/i.test(text);
    throw {
      response: {
        status: 502,
        data: {
          message: isGoogleHtml
            ? 'Backend returned an HTML error page. Check Hostinger API / Supabase is running, or your old GAS Web App deployment.'
            : (preview
              ? `Unexpected backend response: ${preview}`
              : 'Empty response from ERP API. Check Hostinger Node app and SUPABASE_URL / SUPABASE_API_KEY.'),
        },
      },
    };
  }
  return { response, payload };
}

export async function gasRequest(method, path, options = {}) {
  const { data, params = {}, token } = options;
  const apiPath = path.startsWith('/') ? path : `/${path}`;

  // Absolute (https://...) or same-origin relative (/api) for Vercel serverless
  const url = GAS_API_BASE_URL.startsWith('http')
    ? new URL(GAS_API_BASE_URL)
    : new URL(GAS_API_BASE_URL, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  url.searchParams.set('path', apiPath);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && key !== 'path') {
      url.searchParams.set(key, String(value));
    }
  });

  if (token) {
    url.searchParams.set('token', token);
  }

  let httpMethod = method.toUpperCase();
  if (httpMethod !== 'GET' && httpMethod !== 'POST') {
    url.searchParams.set('_method', httpMethod);
    httpMethod = 'POST';
  }

  const cacheKey = httpMethod === 'GET' ? url.toString() : null;
  // /products and /customers carry embedded base64 photos (up to 5 per product) and are
  // fetched by almost every screen (pickers, POS, purchases, warehouse) — serving them from
  // the short in-memory cache instead of bypassing it cuts Vercel bandwidth dramatically.
  // Every create/update/delete for these already calls clearGasCache() to stay fresh.
  const bypassCache =
    apiPath === '/dashboard/bootstrap'
    || apiPath === '/dashboard/stats'
    || apiPath === '/dashboard/charts'
    || apiPath === '/orders'
    || apiPath === '/orders/sync'
    || apiPath === '/orders/revision'
    || apiPath === '/invoices'
    || apiPath === '/payments'
    || apiPath === '/expenses'
    || apiPath === '/purchases'
    || apiPath === '/lab'
    || apiPath === '/lab/counts'
    || apiPath === '/tasks'
    || apiPath.startsWith('/tasks/')
    || apiPath === '/backups'
    || apiPath === '/broadcasts'
    || apiPath.startsWith('/broadcasts/');

  if (cacheKey && !bypassCache) {
    const cached = cacheGet(cacheKey);
    if (cached) return cached;
  }

  const init = {
    method: httpMethod,
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
  };

  if (data !== undefined && httpMethod === 'POST') {
    init.body = JSON.stringify(data);
  }

  let resultPair;
  try {
    resultPair = await fetchOnce(url.toString(), init);
  } catch (err) {
    // A save may have reached the server before the connection broke. Repeating it could record a payment twice.
    if (httpMethod !== 'GET') throw err;
    await new Promise((r) => setTimeout(r, 350));
    resultPair = await fetchOnce(url.toString(), init);
  }

  const { response, payload } = resultPair;
  const appStatus = payload._status;
  if (appStatus >= 400) {
    if (appStatus === 401) {
      handleUnauthorized(apiPath);
    }
    throw {
      response: {
        status: appStatus,
        data: stripStatus(payload),
      },
    };
  }

  const result = {
    data: stripStatus(payload),
    status: response.status,
  };

  if (cacheKey && !bypassCache) {
    cacheSet(cacheKey, result);
  } else if (!cacheKey) {
    getCache.clear();
    if (/^\/(orders|invoices|payments|expenses|purchases|customers|vendors|pos-register)(\/|$)/.test(apiPath)) {
      notifyDataChanged('accounting');
    }
  }

  return result;
}

export function withToken(options = {}) {
  const token = tokenStorage.getToken();
  return token ? { ...options, token } : options;
}

export { GAS_API_BASE_URL };

/** Saves a file from the API on this computer. An error comes back as JSON, like everywhere else. */
export async function downloadFile(path, name) {
  const url = GAS_API_BASE_URL.startsWith('http')
    ? new URL(GAS_API_BASE_URL)
    : new URL(GAS_API_BASE_URL, window.location.origin);
  url.searchParams.set('path', path);
  url.searchParams.set('name', name);
  const response = await fetch(url, { headers: { 'x-auth-token': tokenStorage.getToken() || '' } });
  if (!response.ok) throw new Error('The file could not be downloaded.');
  if ((response.headers.get('content-type') || '').includes('json')) throw new Error((await response.json()).message);
  const address = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
