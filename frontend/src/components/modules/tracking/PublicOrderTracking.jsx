import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { trackPublic, trackDeliverPublic } from '@/services/api';
import { tokenStorage } from '@/services/tokenStorage';
import { INVOICE_REQUIRED_MESSAGE } from '@/utils/deliveryRules';
import { getStatusColor } from '@/utils/helpers';
import OrderProgressTimeline from './OrderProgressTimeline';
import { useBrand } from '@/context/BrandContext';
import {
  Search, Package, Hash, RefreshCw, User, Truck,
} from 'lucide-react';
import { toast } from 'sonner';

/**
 * Public order tracking — no ERP login.
 * Shows only: customer name, order status, items with quantity and size (no prices / balance).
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
    if (!/^(?:[0-9]{2}[a-z]{3}|TRK-[a-z0-9]+)$/i.test(code)) {
      setLoading(false);
      setSearched(true);
      setError('Enter the tracking ID from your slip or message');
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
      setError(err?.response?.data?.message || err?.message || 'Order not found. Check your tracking ID.');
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
    if (!/^(?:[0-9]{2}[a-z]{3}|TRK-[a-z0-9]+)$/i.test(code)) {
      toast.error('Enter the tracking ID from your slip or message');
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

  const items = useMemo(() => (
    (Array.isArray(order?.products) ? order.products : []).filter((p) => String(p?.name || '').trim())
  ), [order]);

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
                Enter the tracking ID from your slip or message.
              </p>
            </div>
            <form onSubmit={onSubmit} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Hash className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
                <Input
                  className="pl-9 h-11"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tracking ID"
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
                {items.length === 0 ? (
                  <p className="text-sm text-gray-400">No items listed</p>
                ) : (
                  <ul className="space-y-2">
                    {items.map((item, i) => (
                      <li
                        key={`${item.name}-${i}`}
                        data-testid={`track-item-${i}`}
                        className="flex items-center justify-between gap-4 rounded-xl bg-gray-50 border border-gray-100 px-4 py-3 text-sm font-semibold"
                        style={{ color: '#24211e' }}
                      >
                        <span className="min-w-0 break-words">
                          {item.name}
                          {item.size && <span className="block text-xs font-normal text-gray-600">Size: {item.size}</span>}
                        </span>
                        {Number(item.quantity) > 0 && (
                          <span className="shrink-0 text-right">
                            <span className="block text-xs font-normal text-gray-600">Quantity</span>
                            {item.quantity}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <OrderProgressTimeline order={order} />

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
