import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ordersAPI } from '@/services/api';
import { formatDate } from '@/utils/helpers';
import { barcodeBlock, printHtml, printOnLoadScript, documentFileName } from '@/utils/printHelpers';
import { blackQrPng, verifyUrlForSlip } from '@/utils/slipQr';
import { useBrand } from '@/context/BrandContext';
import { ArrowLeft, Printer, Save } from 'lucide-react';
import { toast } from 'sonner';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

const DeliverySlip = () => {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { company } = useBrand();
  const [order, setOrder] = useState(null);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ordersAPI.getById(orderId);
      const o = res.data;
      setOrder(o);
      setDeliveryAddress(o.deliveryAddress || o.customerAddress || '');
    } catch (err) {
      console.error(err);
      toast.error('Failed to load order');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  const saveAddress = async () => {
    if (!order) return;
    setSaving(true);
    try {
      await ordersAPI.update(order.id, { ...order, deliveryAddress });
      toast.success('Delivery address saved');
      setOrder({ ...order, deliveryAddress });
    } catch (err) {
      console.error(err);
      toast.error('Failed to save address');
    } finally {
      setSaving(false);
    }
  };

  const printDeliveryTicket = async () => {
    if (!order) return;
    const orderNumber = order.orderId || order.trackingNumber || order.id;
    const barcode = `OUT-${orderNumber}`;
    const tracking = order.trackingNumber || orderNumber;
    const companyName = company.name || 'Amazon Printing Services';
    const address = deliveryAddress || order.customerAddress || '';
    const items = (order.products || []).map((item) => {
      const details = [item.variationName, item.size, item.material].filter(Boolean).join(' · ');
      return `<tr><td><strong>${escapeHtml(item.name)}</strong>
        ${details ? `<small>${escapeHtml(details)}</small>` : ''}</td>
        <td class="quantity">${escapeHtml(item.quantity ?? 0)}</td></tr>`;
    }).join('');
    const title = documentFileName({ docType: 'Delivery Ticket', customerName: order.customerName, orderNumber });
    let verifyQr;
    try {
      verifyQr = await blackQrPng(verifyUrlForSlip({ trackingNumber: tracking }));
      if (!verifyQr) throw new Error('QR code unavailable');
    } catch {
      toast.error('Could not generate the verification QR. Please try again.');
      return;
    }

    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
  @page { size:3in 5in; margin:3mm; }
  * { box-sizing:border-box; }
  body { margin:0; font:9pt/1.3 Arial,Helvetica,sans-serif; color:#171717; }
  .ticket { width:100%; border:1px solid #d6c9c0; border-radius:3mm; }
  .header { padding:3mm 3.5mm; color:#fff; background-color:#171717;
    background-image:repeating-linear-gradient(125deg,transparent 0 5mm,#ffffff14 5mm 5.4mm);
    border-bottom:1.4mm solid #ff6900; border-radius:2.7mm 2.7mm 0 0;
    print-color-adjust:exact; -webkit-print-color-adjust:exact; }
  .brand { font-size:8pt; font-weight:700; }
  h1 { margin:1mm 0 0; font-size:16pt; line-height:1.05; }
  .order-number { margin-top:1.1mm; font:700 12pt Consolas,monospace; color:#ffb377; overflow-wrap:anywhere; }
  .details { padding:2.5mm 3.5mm; overflow-wrap:anywhere; }
  .recipient { font-size:10.5pt; }
  .address { white-space:pre-line; }
  .dates { margin-top:1.5mm; color:#4a4541; font-size:8pt; }
  table { width:100%; border-collapse:collapse; }
  thead { display:table-header-group; }
  tr { break-inside:avoid; }
  th,td { text-align:left; padding:1.3mm 3.5mm; border-bottom:1px solid #ebe3de; overflow-wrap:anywhere; }
  th { background:#fff0e5; color:#352319; font-size:8pt; print-color-adjust:exact; -webkit-print-color-adjust:exact; }
  .quantity { text-align:right; width:12mm; }
  small { display:block; color:#4a4541; font-size:8pt; }
  .codes { break-inside:avoid; text-align:center; padding:2mm 2mm 2.5mm; margin-top:1mm; background:#fff; }
  .verification { display:flex; align-items:center; justify-content:center; gap:2mm; margin-bottom:1.5mm; }
  .verification img { width:23mm; height:23mm; }
  .verification div { text-align:left; max-width:34mm; overflow-wrap:anywhere; }
  .barcode-wrap { max-width:60mm; margin:0 auto; padding:0 3mm; background:white; }
  .barcode-wrap svg { max-width:100%; height:auto; }
  .code-label { font-weight:800; font-size:8pt; letter-spacing:.07em; text-transform:uppercase; }
</style></head><body>
<main class="ticket">
  <header class="header">
    <div class="brand">${escapeHtml(companyName)}</div>
    <h1>Delivery Ticket</h1>
    <div class="order-number">${escapeHtml(orderNumber)}</div>
  </header>
  <section class="details">
    <strong class="recipient">${escapeHtml(order.customerName)}</strong>
    ${address ? `<div class="address">${escapeHtml(address)}</div>` : ''}
    ${order.customerPhone ? `<div>${escapeHtml(order.customerPhone)}</div>` : ''}
    <div class="dates">Booked ${escapeHtml(formatDate(order.date))}${order.deliveryDate ? ` · Delivery ${escapeHtml(formatDate(order.deliveryDate))}` : ''}</div>
  </section>
  <table>
    <thead><tr><th>Order items</th><th class="quantity">Qty</th></tr></thead>
    <tbody>${items || '<tr><td colspan="2">No items</td></tr>'}</tbody>
  </table>
  <section class="codes">
    <div class="verification"><img src="${verifyQr}" alt="Scan to verify">
      <div><strong class="code-label">Scan to Verify</strong><br>${escapeHtml(tracking)}</div>
    </div>
    <div class="code-label">Out Delivery</div>
    ${barcodeBlock(barcode, { height: 38 })}
  </section>
</main>
${printOnLoadScript(700)}
</body></html>`;

    const res = printHtml(html, { width: 390, height: 720, fallbackPopup: true });
    if (!res.ok) toast.error('Print dialog blocked. Allow printing for the delivery ticket.');
  };

  if (loading) return <div className="py-16 text-center text-gray-500">Loading delivery slip...</div>;
  if (!order) return <div className="py-16 text-center text-gray-500">Order not found</div>;

  return (
    <div className="space-y-4 max-w-3xl mx-auto" data-testid="delivery-slip">
      <div className="erp-page-banner flex flex-wrap items-center justify-between gap-3 no-print">
        <Button variant="outline" onClick={() => navigate('/orders')}>
          <ArrowLeft className="h-4 w-4 mr-2" />Back to Orders
        </Button>
        <h1 className="mr-auto">Delivery Ticket</h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={saving} onClick={saveAddress}>
            <Save className="h-4 w-4 mr-2" />{saving ? 'Saving…' : 'Save Address'}
          </Button>
          <Button className="bg-black text-white hover:bg-black/90" onClick={printDeliveryTicket}>
            <Printer className="h-4 w-4 mr-2" />Print Delivery Ticket
          </Button>
        </div>
      </div>

      <div className="no-print mb-2">
        <Label>Delivery Address</Label>
        <Textarea rows={3} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} />
        <p className="text-xs text-gray-500 mt-1">3 × 5 inch delivery ticket</p>
      </div>

      <div className="bg-white border-2 border-black p-6">
        <div className="flex justify-between border-b-2 border-black pb-3 mb-4">
          <div>
            <h1 className="text-xl font-black">{company.name || 'Amazon Printing Services'}</h1>
            <p className="text-xs">{company.address || 'King Road, Mandi Bahauddin'}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-black tracking-[0.15em] uppercase">Delivery Ticket</p>
            <p className="text-lg font-black">{order.orderId}</p>
          </div>
        </div>
        <p className="text-sm"><strong>{order.customerName}</strong> · {order.customerPhone}</p>
        <p className="text-sm whitespace-pre-line mt-1">{deliveryAddress || order.customerAddress || '—'}</p>
      </div>
    </div>
  );
};

export default DeliverySlip;
