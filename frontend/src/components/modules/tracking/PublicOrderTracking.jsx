import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { trackPublic, trackDeliverPublic } from '@/services/api';
import { tokenStorage } from '@/services/tokenStorage';
import { INVOICE_REQUIRED_MESSAGE } from '@/utils/deliveryRules';
import { getStatusColor } from '@/utils/helpers';
import { normalizeOrderStatus, ORDER_STATUS } from '@/utils/constants';
import { useBrand } from '@/context/BrandContext';
import {
  Search, Package, Check, Clock, ClipboardCheck, Hash, PackageCheck, Pencil, Printer,
  RefreshCw, User, Truck, X,
} from 'lucide-react';
import { toast } from 'sonner';

const stageIcons = {
  [ORDER_STATUS.PENDING]: Clock,
  [ORDER_STATUS.RECEIVED]: Package,
  [ORDER_STATUS.DESIGNING]: Pencil,
  [ORDER_STATUS.PROOF_APPROVAL]: ClipboardCheck,
  [ORDER_STATUS.PRINTING]: Printer,
  [ORDER_STATUS.READY]: Truck,
  [ORDER_STATUS.DELIVERED]: PackageCheck,
  [ORDER_STATUS.CANCELLED]: X,
};

/**
 * Public order tracking — no ERP login.
 * Shows only: customer name, order status, item names (no prices / balance).
 */
const PublicOrderTracking = () => {
  const { code: routeCode } = useParams();
  const navigate = useNavigate();
  const { company, primary } = useBrand();
  const accent = primary || '#c84208';

  const [query, setQuery] = useState(routeCode || '');
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(Boolean(routeCode));
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const [delivering, setDelivering] = useState(false);
  const staffLoggedIn = Boolean(tokenStorage.getToken());

  const companyName = company?.name || 'Amazon Printing Services';

  const lookup = useCallback(async (raw) => {
    const code = String(raw || '').trim();
    if (!code) {
      setError('Enter Order ID or Tracking Number');
      setOrder(null);
      return;
    }
    setLoading(true);
    setError('');
    setSearched(true);
    try {
      const res = await trackPublic(code);
      const data = res?.data || res;
      if (!data || (!data.orderId && !data.trackingNumber && !data.status)) {
        throw new Error('Order not found');
      }
      setOrder(data);
      const trackCode = data.trackCode || data.trackingNumber || data.orderId || code;
      if (String(routeCode || '') !== String(trackCode)) {
        navigate(`/track/${encodeURIComponent(trackCode)}`, { replace: true });
      }
    } catch (err) {
      console.error(err);
      setOrder(null);
      setError(err?.response?.data?.message || err?.message || 'Order not found. Check your Order ID / Tracking Number.');
    } finally {
      setLoading(false);
    }
  }, [navigate, routeCode]);

  useEffect(() => {
    if (routeCode) {
      setQuery(routeCode);
      lookup(routeCode);
    }
  }, [routeCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSubmit = (e) => {
    e.preventDefault();
    const code = String(query || '').trim();
    if (!code) {
      toast.error('Enter Order ID or Tracking Number');
      return;
    }
    navigate(`/track/${encodeURIComponent(code)}`);
  };

  const confirmWebsiteDelivery = async () => {
    if (!order) return;
    if (!staffLoggedIn) {
      toast.error('Staff login required to confirm delivery');
      return;
    }
    if (order.invoiceRequired || !order.hasInvoice) {
      toast.error(order.invoiceRequiredMessage || INVOICE_REQUIRED_MESSAGE);
      return;
    }
    if (!window.confirm(`Confirm delivery of ${order.orderId || 'this order'}?`)) return;
    setDelivering(true);
    try {
      const code = order.trackCode || order.trackingNumber || order.orderId || routeCode;
      const res = await trackDeliverPublic(code);
      const data = res.data || {};
      toast.success(`${data.orderId || order.orderId} delivered and closed`);
      await lookup(code);
    } catch (err) {
      toast.error(err?.response?.data?.message || INVOICE_REQUIRED_MESSAGE);
    } finally {
      setDelivering(false);
    }
  };

  const timeline = useMemo(() => {
    if (!order) return [];
    if (order.cancelled) return [{ status: ORDER_STATUS.CANCELLED, current: true }];
    const steps = Array.isArray(order.timeline) ? order.timeline : [];
    const status = normalizeOrderStatus(order.status);
    const active = steps.findIndex((step) => step.current || step.status === status);
    return active < 0
      ? [{ status, current: true }]
      : steps.map((step, index) => ({ ...step, done: index < active, current: index === active }));
  }, [order]);

  const itemNames = useMemo(() => {
    if (!Array.isArray(order?.products)) return [];
    return order.products
      .map((p) => String(p?.name || '').trim())
      .filter(Boolean);
  }, [order]);

  return (
    <div className="min-h-screen" style={{ background: 'linear-gradient(180deg, #FFF7F2 0%, #F5F7FB 38%, #F5F7FB 100%)' }} data-testid="public-order-tracking">
      <header className="border-b border-orange-100/80 bg-white/90 backdrop-blur sticky top-0 z-10">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center gap-3">
          {company?.logo ? (
            <img src={company.logo} alt="" className="h-10 w-10 object-contain rounded-lg" />
          ) : (
            <div className="h-10 w-10 rounded-xl flex items-center justify-center text-white font-bold" style={{ backgroundColor: accent }}>
              {(companyName || 'A').charAt(0)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold truncate" style={{ color: '#24211e' }}>{companyName}</h1>
            <p className="text-xs text-gray-500">Order Tracking · No login required</p>
          </div>
          <Link
            to="/login"
            className="text-xs font-semibold text-gray-500 hover:text-gray-800 shrink-0"
          >
            Staff login
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        <div className="rounded-2xl border border-orange-100 bg-white shadow-sm overflow-hidden">
          <div className="h-1.5" style={{ backgroundColor: accent }} />
          <div className="p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-2xl font-bold" style={{ color: '#24211e' }}>Track your order</h2>
              <p className="text-sm text-gray-600 mt-1">
                Enter Order ID or Tracking Number.
              </p>
            </div>
            <form onSubmit={onSubmit} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Hash className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                <Input
                  className="pl-9 h-11"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. ORD-2026-001 or TRK-4821"
                  data-testid="track-input"
                />
              </div>
              <Button type="submit" className="h-11 text-white px-6" style={{ backgroundColor: accent }} disabled={loading} data-testid="track-submit">
                {loading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : <Search className="h-4 w-4 mr-2" />}
                Track
              </Button>
            </form>
          </div>
        </div>

        {loading && (
          <div className="rounded-2xl bg-white border border-gray-100 p-10 text-center text-gray-500">
            Looking up your order…
          </div>
        )}

        {!loading && error && searched && (
          <div className="rounded-2xl bg-white border border-rose-100 p-6 text-center">
            <Package className="h-10 w-10 mx-auto text-rose-300 mb-2" />
            <p className="font-semibold text-rose-700">Order not found</p>
            <p className="text-sm text-gray-600 mt-1">{error}</p>
          </div>
        )}

        {!loading && order && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-orange-100 bg-white shadow-sm p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <User className="h-5 w-5 shrink-0" style={{ color: accent }} />
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold">Customer</p>
                    <p className="text-xl font-bold truncate" style={{ color: '#24211e' }}>
                      {order.customerName || '—'}
                    </p>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold mb-1">Order status</p>
                  <Badge className={`${getStatusColor(order.status)} text-sm px-3 py-1`}>
                    {order.status || 'Unknown'}
                  </Badge>
                </div>
              </div>

              {order.invoiceRequired && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="track-invoice-required">
                  {order.invoiceRequiredMessage || INVOICE_REQUIRED_MESSAGE}
                </div>
              )}

              {staffLoggedIn && !order.cancelled && !/delivered|closed/i.test(String(order.status || '')) && (
                <Button
                  type="button"
                  className="text-white"
                  style={{ backgroundColor: order.hasInvoice ? accent : '#94a3b8' }}
                  disabled={delivering}
                  onClick={confirmWebsiteDelivery}
                  data-testid="track-deliver-button"
                >
                  <Truck className="h-4 w-4 mr-1" />
                  {delivering ? 'Confirming…' : 'Confirm delivery'}
                </Button>
              )}

              <div>
                <p className="text-[11px] uppercase tracking-wider text-gray-500 font-semibold mb-2 flex items-center gap-1">
                  <Package className="h-3.5 w-3.5" style={{ color: accent }} /> Items
                </p>
                {itemNames.length === 0 ? (
                  <p className="text-sm text-gray-400">No items listed</p>
                ) : (
                  <ul className="space-y-2">
                    {itemNames.map((name, i) => (
                      <li
                        key={`${name}-${i}`}
                        className="rounded-xl bg-gray-50 border border-gray-100 px-4 py-3 text-sm font-semibold"
                        style={{ color: '#24211e' }}
                      >
                        {name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {timeline.length > 0 && (
              <div className="rounded-2xl border border-orange-100 bg-white shadow-sm p-5 sm:p-6">
                <h4 className="text-sm font-semibold uppercase tracking-wider text-gray-700 mb-4">Progress</h4>
                <ol className="space-y-0">
                  {timeline.map((step, i) => {
                    const done = step.done;
                    const current = step.current;
                    const Icon = done ? Check : stageIcons[step.status] || Package;
                    const color = getStatusColor(step.status);
                    return (
                      <li key={step.status} className="flex gap-4" aria-current={current ? 'step' : undefined}>
                        <div className="flex w-14 shrink-0 flex-col items-center" aria-hidden="true">
                          <div
                            className={`relative flex shrink-0 items-center justify-center rounded-full ${
                              current ? `h-14 w-14 ${color}` : done ? 'h-9 w-9 bg-emerald-600 text-white' : 'h-9 w-9 border border-gray-200 bg-gray-50 text-gray-500'
                            }`}
                          >
                            {current && <span className="pointer-events-none absolute inset-0 rounded-full border-2 border-current opacity-30 motion-safe:animate-ping" />}
                            <Icon className={current ? 'h-7 w-7' : 'h-4 w-4'} />
                          </div>
                          {i < timeline.length - 1 && (
                            <div className={`w-0.5 flex-1 min-h-[18px] ${done ? 'bg-emerald-300' : 'bg-gray-200'}`} />
                          )}
                        </div>
                        <div className={current ? 'pb-6 pt-1' : 'pb-5 pt-1.5'}>
                          <p className={current ? `inline-block rounded-md px-2.5 py-1 text-base font-bold ${color}` : `text-sm font-semibold ${done ? 'text-emerald-800' : 'text-gray-500'}`}>{step.status}</p>
                          {current && <p className="mt-1 text-xs text-gray-600">Current stage</p>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            <p className="text-center text-xs text-gray-500 pb-8">
              {order.companyNote || 'Keep this link to check status anytime.'}
            </p>
          </div>
        )}
      </main>
    </div>
  );
};

export default PublicOrderTracking;
