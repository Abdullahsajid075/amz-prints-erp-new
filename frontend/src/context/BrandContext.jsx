import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { gasRequest, withToken } from '@/services/gasClient';
import { BRAND_BLACK, BRAND_ORANGE, migrateThemeColors } from '@/utils/brandColors';

const STAFF_CACHE_KEY = 'amz_erp_brand_v2';
// Public pages get no stamp or signature, so they must not replace the copy that staff print from.
const PUBLIC_CACHE_KEY = 'amz_erp_brand_public_v1';

const defaultBrand = {
  company: {
    name: 'AMZ Prints',
    tagline: 'Professional Printing & Advertising Services',
    address: '',
    phone: '',
    email: '',
    website: '',
    taxId: '',
    authorizedSignatory: 'Authorized Person',
    logo: '',
    stamp: '',
    signature: '',
    paymentQr: '',
    paymentQrAccountName: '',
    showPaymentQr: true,
  },
  theme: {
    primary: BRAND_ORANGE,
    secondary: BRAND_BLACK,
    accent: '#10B981',
  },
  invoice: {
    prefix: 'INV-',
    taxRate: 0,
    terms: 'Payment due within 30 days.',
    showQR: true,
    showStamp: true,
    showSignature: true,
    showPaymentQr: true,
    template: 'bold',
  },
};

function readCachedBrand(cacheKey) {
  try {
    const raw = localStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.company) return null;
    return {
      company: { ...defaultBrand.company, ...(parsed.company || {}) },
      theme: migrateThemeColors({ ...defaultBrand.theme, ...(parsed.theme || {}) }),
      invoice: { ...defaultBrand.invoice, ...(parsed.invoice || {}) },
    };
  } catch {
    return null;
  }
}

function writeCachedBrand(cacheKey, brand) {
  try {
    localStorage.setItem(cacheKey, JSON.stringify({
      company: brand.company,
      theme: brand.theme,
      invoice: brand.invoice,
    }));
  } catch {
    /* quota */
  }
}

function pickImageField(data, topKey, nestedVal) {
  // Top-level keys win even when empty (clear stamp/signature must stick)
  if (Object.prototype.hasOwnProperty.call(data, topKey)) return data[topKey] || '';
  return nestedVal || '';
}

function normalizeBrandPayload(data) {
  if (!data || typeof data !== 'object') return null;
  const companyRaw = typeof data.company === 'object' ? data.company : {};
  const company = { ...defaultBrand.company, ...companyRaw };
  company.logo = pickImageField(data, 'companyLogo', company.logo);
  company.stamp = pickImageField(data, 'companyStamp', company.stamp);
  company.signature = pickImageField(data, 'companySignature', company.signature);
  company.paymentQr = pickImageField(data, 'companyPaymentQr', company.paymentQr);
  const invoice = { ...defaultBrand.invoice, ...(typeof data.invoice === 'object' ? data.invoice : {}) };
  // Non-invoice print builders (POS/order/delivery slips) only receive `company`,
  // so mirror the Settings toggle here instead of threading `invoice` everywhere.
  company.showPaymentQr = invoice.showPaymentQr !== false;
  return {
    company,
    theme: migrateThemeColors({ ...defaultBrand.theme, ...(typeof data.theme === 'object' ? data.theme : {}) }),
    invoice,
  };
}

function imgSig(v) {
  if (!v) return '0';
  const s = String(v);
  // Prefix of data-URLs is identical — use length + tail so stamp/signature changes detect
  return `${s.length}:${s.slice(-80)}`;
}

function brandSignature(b) {
  if (!b) return '';
  const { logo, stamp, signature, paymentQr, ...companyText } = b.company || {};
  return [
    ...[logo, stamp, signature, paymentQr].map(imgSig),
    JSON.stringify([companyText, b.theme, b.invoice]),
  ].join('|');
}

const BrandContext = createContext(null);

export const useBrand = () => {
  const ctx = useContext(BrandContext);
  if (!ctx) throw new Error('useBrand must be used within BrandProvider');
  return ctx;
};

/** `staff` is for the signed-in app. Pages that customers open leave it out. Never mounts on /login. */
export const BrandProvider = ({ staff = false, children }) => {
  const cacheKey = staff ? STAFF_CACHE_KEY : PUBLIC_CACHE_KEY;
  const initial = useRef(readCachedBrand(cacheKey));
  const [brand, setBrand] = useState(initial.current || defaultBrand);
  const [loading, setLoading] = useState(!initial.current);
  const booted = useRef(false);
  const sigRef = useRef(brandSignature(initial.current || defaultBrand));

  const applyTheme = useCallback((theme) => {
    const root = document.documentElement;
    if (theme?.primary) root.style.setProperty('--brand-primary', theme.primary);
    if (theme?.secondary) {
      root.style.setProperty('--brand-secondary', theme.secondary);
    }
    if (theme?.accent) root.style.setProperty('--brand-accent', theme.accent);
  }, []);

  const applyBrand = useCallback((next) => {
    if (!next) return;
    const sig = brandSignature(next);
    if (sig === sigRef.current) return;
    sigRef.current = sig;
    setBrand(next);
    applyTheme(next.theme);
    writeCachedBrand(cacheKey, next);
  }, [applyTheme, cacheKey]);

  const refreshBrand = useCallback(async () => {
    try {
      const options = staff ? withToken() : {};
      // Signed out: the app shell is about to open the login page.
      if (staff && !options.token) return;
      const res = await gasRequest('GET', staff ? '/branding' : '/public/branding', options);
      const next = normalizeBrandPayload(res.data);
      if (next) applyBrand(next);
    } catch {
      /* keep cache */
    } finally {
      setLoading(false);
    }
  }, [applyBrand, staff]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    applyTheme((initial.current || defaultBrand).theme);
    setLoading(false);
    refreshBrand();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo(
    () => ({
      brand,
      loading,
      refreshBrand,
      primary: brand.theme.primary,
      secondary: brand.theme.secondary,
      company: brand.company,
    }),
    [brand, loading, refreshBrand]
  );

  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
};

export default BrandContext;
