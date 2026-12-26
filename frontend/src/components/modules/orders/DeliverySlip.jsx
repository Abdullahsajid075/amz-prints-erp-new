import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import PageHeader, { PagePanel } from '@/components/shared/PageHeader';
import { customersAPI, ordersAPI } from '@/services/api';
import { printHtml } from '@/utils/printHelpers';
import { blackQrPng, verifyUrlForSlip } from '@/utils/slipQr';
import { buildDeliveryCardsHtml, deliveryCards, CARDS_PER_SHEET } from '@/utils/deliveryCards';
import { customerDisplayCode } from '@/utils/customerHelpers';
import { isReadyForDeliveryStatus } from '@/utils/deliveryRules';
import { useBrand } from '@/context/BrandContext';
import { useLiveOrderData } from '@/context/LiveOrdersContext';
import { ArrowLeft, Minus, Plus, Printer, Save } from 'lucide-react';
import { toast } from 'sonner';

const MAX_COPIES = 50;
const SHEET_W = 794; // A4 in CSS pixels
const SHEET_H = 1123;

const savedAddress = (order) => order.deliveryAddress || order.customerAddress || '';

/** The A4 sheets exactly as they print, scaled to the space there is. */
function SheetPreview({ html, sheets }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, width / SHEET_W);
  return (
    <div ref={box} className="overflow-hidden bg-white shadow-sm ring-1 ring-black/10" style={{ height: SHEET_H * sheets * scale }}>
      <iframe
        title="Delivery slip preview"
        srcDoc={html}
        sandbox=""
        tabIndex={-1}
        className="pointer-events-none origin-top-left border-0"
        style={{ width: SHEET_W, height: SHEET_H * sheets, transform: `scale(${scale})` }}
        data-testid="delivery-slip-preview"
      />
    </div>
  );
}

const DeliverySlip = () => {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { company } = useBrand();
  const { orders, loading } = useLiveOrderData();
  // Order id → number of cards, in the order they were picked.
  const [picked, setPicked] = useState(() => new Map(orderId ? [[String(orderId), 1]] : []));
  const [addresses, setAddresses] = useState({});
  const [codes, setCodes] = useState(null);
  const [qrs, setQrs] = useState({});
  const [savingId, setSavingId] = useState('');
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    customersAPI.getAll()
      .then((res) => setCodes(new Map((res.data || []).map((c) => [String(c.id), customerDisplayCode(c)]))))
      .catch(() => setCodes(new Map()));
  }, []);

  const choices = useMemo(() => {
    const opened = orders.filter((o) => String(o.id) === String(orderId));
    return [...opened, ...orders.filter((o) => String(o.id) !== String(orderId) && isReadyForDeliveryStatus(o.status))];
  }, [orders, orderId]);

  const chosen = useMemo(
    () => [...picked].map(([id, copies]) => ({ order: choices.find((o) => String(o.id) === id), copies })).filter((row) => row.order),
    [picked, choices],
  );

  const qrFor = async (order) => qrs[order.id]
    || blackQrPng(verifyUrlForSlip({ trackingNumber: order.trackingNumber || order.orderId || order.id })).catch(() => '');

  useEffect(() => {
    const missing = chosen.filter(({ order }) => !qrs[order.id]);
    if (!missing.length) return undefined;
    let stale = false;
    Promise.all(missing.map(async ({ order }) => [order.id, await qrFor(order)])).then((made) => {
      const drawn = made.filter(([, qr]) => qr);
      if (!stale && drawn.length) setQrs((prev) => ({ ...prev, ...Object.fromEntries(drawn) }));
    });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, qrs]);

  const addressOf = (order) => addresses[order.id] ?? savedAddress(order);
  const codeOf = (order) => {
    const id = String(order.customerId || '');
    return !id || id === 'cust_walkin' ? '' : codes?.get(id) || id;
  };
  const cardsWith = (qrOf) => deliveryCards(chosen.map(({ order, copies }) => ({
    order, copies, address: addressOf(order), customerCode: codeOf(order), qr: qrOf(order),
  })));

  const cards = cardsWith((order) => qrs[order.id]);
  const sheets = Math.max(1, Math.ceil(cards.length / CARDS_PER_SHEET));

  const setCopies = (id, copies) => setPicked((prev) => {
    const next = new Map(prev);
    if (copies > 0) next.set(String(id), Math.min(MAX_COPIES, copies));
    else next.delete(String(id));
    return next;
  });

  const allPicked = choices.length > 0 && choices.every((o) => picked.has(String(o.id)));
  const toggleAll = () => setPicked((prev) => (
    allPicked ? new Map() : new Map(choices.map((o) => [String(o.id), prev.get(String(o.id)) || 1]))
  ));

  const saveAddress = async (order) => {
    setSavingId(order.id);
    try {
      await ordersAPI.update(order.id, { deliveryAddress: addressOf(order) });
      toast.success('Delivery address saved');
    } catch (err) {
      console.error(err);
      toast.error('Failed to save address');
    } finally {
      setSavingId('');
    }
  };

  const print = async () => {
    setPrinting(true);
    try {
      const made = new Map(await Promise.all(chosen.map(async ({ order }) => [order.id, await qrFor(order)])));
      if ([...made.values()].some((qr) => !qr)) {
        toast.error('Could not generate the verification QR. Please try again.');
        return;
      }
      const html = buildDeliveryCardsHtml(cardsWith((order) => made.get(order.id)), { company });
      const res = printHtml(html, { width: 900, height: 1200, fallbackPopup: true });
      if (!res.ok) toast.error('Print dialog blocked. Allow printing for the delivery slip.');
    } finally {
      setPrinting(false);
    }
  };

  if (loading) return <div className="py-16 text-center text-gray-500">Loading delivery slips...</div>;

  return (
    <div className="erp-page space-y-4" data-testid="delivery-slip">
      <PageHeader
        title="Delivery Slips"
        subtitle={`Visiting card size · ${CARDS_PER_SHEET} on one A4 page`}
        actions={(
          <>
            <Button variant="outline" onClick={() => navigate('/orders')}>
              <ArrowLeft className="h-4 w-4" />Back to Orders
            </Button>
            <Button disabled={!cards.length || !codes || printing} onClick={print} data-testid="print-delivery-slips">
              <Printer className="h-4 w-4" />Print {cards.length} {cards.length === 1 ? 'slip' : 'slips'}
            </Button>
          </>
        )}
      />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
        <PagePanel
          title="Orders to print"
          subtitle="Orders ready for delivery. Slips fill the left side first, then the right."
          action={choices.length > 1 && (
            <Button size="sm" variant="outline" onClick={toggleAll} data-testid="pick-all-slips">{allPicked ? 'Clear all' : 'Select all'}</Button>
          )}
        >
          {!choices.length ? (
            <p className="py-6 text-center text-sm text-gray-500">No orders are ready for delivery.</p>
          ) : (
            <ul className="divide-y divide-black/[0.06]">
              {choices.map((order) => {
                const copies = picked.get(String(order.id)) || 0;
                return (
                  <li key={order.id} className="py-2.5 first:pt-0 last:pb-0" data-testid={`slip-order-${order.id}`}>
                    <div className="flex items-center gap-3">
                      <Checkbox id={`slip-${order.id}`} checked={copies > 0} onCheckedChange={(on) => setCopies(order.id, on ? 1 : 0)} />
                      <Label htmlFor={`slip-${order.id}`} className="min-w-0 flex-1 cursor-pointer">
                        <span className="block truncate text-sm font-semibold text-ink">{order.customerName}</span>
                        <span className="block truncate text-xs font-normal text-slate-500">
                          {order.orderId} · {(order.products || []).map((p) => `${p.name} × ${p.quantity}`).join(', ') || 'No items'}
                        </span>
                      </Label>
                      {copies > 0 && (
                        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Copies">
                          <Button size="icon" variant="outline" className="h-8 w-8" aria-label="One copy less" disabled={copies <= 1} onClick={() => setCopies(order.id, copies - 1)}><Minus className="h-3 w-3" /></Button>
                          <span className="w-6 text-center text-sm font-semibold" data-testid={`slip-copies-${order.id}`}>{copies}</span>
                          <Button size="icon" variant="outline" className="h-8 w-8" aria-label="One copy more" disabled={copies >= MAX_COPIES} onClick={() => setCopies(order.id, copies + 1)}><Plus className="h-3 w-3" /></Button>
                        </div>
                      )}
                    </div>
                    {copies > 0 && (
                      <div className="mt-2 pl-7">
                        <Textarea
                          rows={2}
                          aria-label="Delivery address"
                          placeholder="Delivery address"
                          value={addressOf(order)}
                          onChange={(e) => setAddresses((prev) => ({ ...prev, [order.id]: e.target.value }))}
                        />
                        {addressOf(order) !== savedAddress(order) && (
                          <Button size="sm" variant="outline" className="mt-1.5" disabled={savingId === order.id} onClick={() => saveAddress(order)}>
                            <Save className="h-3 w-3" />{savingId === order.id ? 'Saving…' : 'Save address'}
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </PagePanel>

        <PagePanel title="Preview" subtitle={cards.length ? `${cards.length} ${cards.length === 1 ? 'slip' : 'slips'} · ${sheets} A4 ${sheets === 1 ? 'page' : 'pages'}` : 'Select an order to see its slip'}>
          <SheetPreview html={buildDeliveryCardsHtml(cards, { company, print: false })} sheets={sheets} />
        </PagePanel>
      </div>
    </div>
  );
};

export default DeliverySlip;
