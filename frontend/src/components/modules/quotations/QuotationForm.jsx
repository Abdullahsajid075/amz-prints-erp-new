import { todayKey } from '@/utils/today';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { GuardedPage } from '@/components/ui/unsaved-guard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { quotationsAPI, productsAPI, customersAPI, vendorsAPI, jobMaterialsAPI } from '@/services/api';
import { applyServerNotificationHint, notifyOrderEvent, openWhatsAppChat } from '@/services/notifications';
import { quotationFollowUpMessage } from '@/utils/whatsappMessages';
import CustomerPicker, { requireCustomer } from '@/components/shared/CustomerPicker';
import LineItemsEditor from '@/components/modules/orders/LineItemsEditor';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { formatCurrency } from '@/utils/helpers';
import { documentFileName, printWithDocumentTitle } from '@/utils/printHelpers';
import BillDiscount from '@/components/modules/orders/BillDiscount';
import { emptyProduct, lineAmount, lineForSave, lineRate, linesFromSaved, linesProblem, linesTotal } from '@/utils/orderLines';
import { makeOrderFromQuotation } from '@/utils/quotationOrder';
import { useBrand } from '@/context/BrandContext';
import { useAuth } from '@/context/AuthContext';
import { ArrowLeft, Save, ShoppingCart, Printer, FileText, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';

/** A quotation keeps the quantity and rate of a service, as the customer sees them. */
const AS_OFFERED = { countServices: true };

const QuotationForm = ({ printMode = false }) => {
  const navigate = useNavigate();
  const unsaved = useRef(null);
  const { quotationId } = useParams();
  const isEdit = !!quotationId;
  const { company, primary } = useBrand();
  const { canAccessModule } = useAuth();
  const accent = primary || '#c84208';

  const [form, setForm] = useState({
    customerId: '',
    customerName: '',
    customerPhone: '',
    customerEmail: '',
    customerAddress: '',
    remarks: '',
    status: 'Draft',
    products: [{ ...emptyProduct(), ask: !isEdit }],
  });
  const [customers, setCustomers] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [materialSetup, setMaterialSetup] = useState({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(!isEdit);

  const total = useMemo(() => linesTotal(form.products), [form.products]);

  const loadCustomers = useCallback(async () => {
    try {
      const res = await customersAPI.getAll();
      setCustomers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await productsAPI.getForPicker();
      setCatalog(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  const loadCostingLists = useCallback(async () => {
    const [vendorRes, setupRes] = await Promise.allSettled([vendorsAPI.getAll(), jobMaterialsAPI.getAll()]);
    if (vendorRes.status === 'fulfilled') setVendors(Array.isArray(vendorRes.value.data) ? vendorRes.value.data : []);
    if (setupRes.status === 'fulfilled') setMaterialSetup(setupRes.value.data || {});
  }, []);

  const loadQuotation = useCallback(async () => {
    if (!quotationId) return;
    setLoading(true);
    try {
      const res = await quotationsAPI.getById(quotationId);
      const q = res.data || {};
      setForm({
        customerId: q.customerId || '',
        customerName: q.customerName || '',
        customerPhone: q.customerPhone || '',
        customerEmail: q.customerEmail || '',
        customerAddress: q.customerAddress || '',
        remarks: q.remarks || '',
        status: q.status || 'Draft',
        products: linesFromSaved(q.products, AS_OFFERED),
        madeOrder: q.madeOrder || null,
        orderId: q.orderId,
        id: q.id,
        date: q.date,
      });
      setLoaded(true);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load quotation');
    } finally {
      setLoading(false);
    }
  }, [quotationId]);

  useEffect(() => {
    if (!printMode) {
      loadCustomers();
      loadCatalog();
      loadCostingLists();
    }
    if (isEdit) loadQuotation();
  }, [isEdit, printMode, loadCustomers, loadCatalog, loadCostingLists, loadQuotation]);

  useEffect(() => {
    if (printMode && !loading && form.id) {
      const title = documentFileName({
        docType: 'Quotation',
        customerName: form.customerName,
        orderNumber: form.orderId,
      });
      const t = setTimeout(() => printWithDocumentTitle(title), 400);
      return () => clearTimeout(t);
    }
  }, [printMode, loading, form.id, form.customerName, form.orderId]);

  const buildPayload = () => ({
    customerId: form.customerId,
    customerName: form.customerName,
    customerPhone: form.customerPhone,
    customerEmail: form.customerEmail,
    customerAddress: form.customerAddress,
    remarks: form.remarks,
    status: form.status,
    products: form.products.map((line) => lineForSave(line, catalog, AS_OFFERED)),
    totalAmount: total,
    balanceAmount: 0,
    advancePayment: 0,
    docType: 'Quotation',
  });

  const notifyQuotation = async (saved) => {
    try {
      const orderLike = {
        ...buildPayload(),
        ...saved,
        orderId: saved?.orderId || form.orderId || '',
        totalAmount: saved?.totalAmount ?? total,
      };
      if (applyServerNotificationHint(saved)) {
        toast.message('WhatsApp opened — tap Send');
        return;
      }
      await notifyOrderEvent({ event: 'quotation', order: orderLike });
      toast.message('Quotation WhatsApp prepared');
    } catch (err) {
      console.warn('Quotation notify failed', err);
    }
  };

  const sendFollowUp = () => {
    const status = String(form.status || '').trim().toLowerCase();
    if (status === 'accepted' || status.includes('accept') || status.includes('converted')) {
      toast.message('Quotation already accepted — follow-up not needed');
      return;
    }
    const phone = form.customerPhone || '';
    if (!phone) {
      toast.error('Customer phone missing — add phone to follow up');
      return;
    }
    const msg = quotationFollowUpMessage({
      name: form.customerName, quoteNo: form.orderId || quotationId, total, companyName: company?.name,
    });
    const result = openWhatsAppChat(phone, msg);
    if (!result.ok) toast.error('Could not open WhatsApp');
    else toast.message('Follow-up opened — tap Send');
  };

  const handleSave = async () => {
    if (!requireCustomer(form)) return;
    const problem = linesProblem(form.products, catalog);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (isEdit && !quotationId) {
      toast.error('Missing quotation id — refresh (will not create duplicate)');
      return;
    }
    setSaving(true);
    try {
      const payload = { ...buildPayload(), id: isEdit ? quotationId : undefined };
      if (isEdit) {
        const updated = await quotationsAPI.update(quotationId, payload);
        unsaved.current?.clear();
        toast.success('Quotation updated');
        await notifyQuotation(updated.data || payload);
        navigate('/quotations');
      } else {
        const created = await quotationsAPI.create(payload);
        unsaved.current?.clear();
        toast.success('Quotation created');
        await notifyQuotation(created.data || payload);
        navigate(`/quotations/${created.data.id}/edit`, { replace: true });
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to save quotation');
    } finally {
      setSaving(false);
    }
  };

  const convertToOrder = async () => {
    if (!requireCustomer(form)) return;
    const problem = linesProblem(form.products, catalog);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    let savedId = '';
    try {
      const { data: saved } = isEdit
        ? await quotationsAPI.update(quotationId, buildPayload())
        : await quotationsAPI.create(buildPayload());
      savedId = saved.id;
      unsaved.current?.clear();
      const { order, already } = await makeOrderFromQuotation(saved, catalog);
      if (already) toast.message(`Order ${order.orderId} was already made from this quotation`);
      else toast.success(`Order ${order.orderId} made. Add the delivery date and save.`);
      if (order.jobNotice) toast.warning(order.jobNotice);
      navigate(canAccessModule('orders') ? `/orders/${order.id}/edit` : '/quotations');
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || err.message || 'Failed to convert to order');
      // The quotation itself is saved; stay on it so a second try does not save another one.
      if (savedId && !isEdit) navigate(`/quotations/${savedId}/edit`, { replace: true });
    } finally {
      setSaving(false);
    }
  };

  if (loading || (isEdit && !loaded)) {
    return <div className="py-16 text-center text-gray-500">Loading quotation…</div>;
  }

  if (printMode) {
    return (
      <div className="max-w-4xl mx-auto bg-white shadow-lg print:shadow-none invoice-container" data-testid="quotation-print">
        <div className="h-2" style={{ backgroundColor: accent }} />
        <div className="p-8 print:p-6">
          <div className="flex justify-between items-start gap-6 border-b-2 pb-5 mb-6" style={{ borderColor: accent }}>
            <div className="flex items-start gap-4">
              {company.logo ? (
                <img src={company.logo} alt="logo" className="h-16 object-contain" />
              ) : (
                <div className="w-16 h-16 rounded-xl flex items-center justify-center text-white text-2xl font-bold" style={{ backgroundColor: accent }}>
                  {(company.name || 'A').charAt(0)}
                </div>
              )}
              <div>
                <h2 className="text-xl font-bold" style={{ color: '#24211e' }}>{company.name || 'AMZ Prints'}</h2>
                <p className="text-sm text-gray-600">{company.tagline}</p>
                <p className="text-xs text-gray-500 mt-1">{[company.address, company.phone, company.email].filter(Boolean).join(' · ')}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-4xl font-black tracking-tight" style={{ color: accent }}>QUOTATION</p>
              <p className="text-lg font-semibold mt-2">{form.orderId || 'Draft'}</p>
              <p className="text-sm text-gray-600">{form.date || todayKey()}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 mb-8">
            <div>
              <p className="text-xs uppercase tracking-wider font-semibold mb-1" style={{ color: accent }}>Quote For</p>
              <p className="font-semibold text-lg">{form.customerName}</p>
              <p className="text-sm text-gray-600">{form.customerPhone}</p>
              <p className="text-sm text-gray-600">{form.customerEmail}</p>
              <p className="text-sm text-gray-600">{form.customerAddress}</p>
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wider font-semibold mb-1" style={{ color: accent }}>Status</p>
              <p className="font-semibold">{form.status || 'Draft'}</p>
            </div>
          </div>

          <table className="w-full text-sm mb-6">
            <thead>
              <tr style={{ backgroundColor: '#24211e', color: '#fff' }}>
                <th className="text-left p-3">#</th>
                <th className="text-left p-3">Description</th>
                <th className="text-right p-3">Qty</th>
                <th className="text-right p-3">Rate</th>
                <th className="text-right p-3">Amount</th>
              </tr>
            </thead>
            <tbody>
              {form.products.map((p, i) => (
                <tr key={p._key} className="border-b border-gray-100">
                  <td className="p-3 text-gray-500">{i + 1}</td>
                  <td className="p-3">
                    <p className="font-medium">{p.name}</p>
                    {(p.size || p.material) && (
                      <p className="text-xs text-gray-500">{[p.size, p.material].filter(Boolean).join(' · ')}</p>
                    )}
                  </td>
                  <td className="p-3 text-right">{p.quantity}</td>
                  <td className="p-3 text-right">{formatCurrency(lineRate(p))}</td>
                  <td className="p-3 text-right font-semibold">{formatCurrency(lineAmount(p))}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end mb-8">
            <div className="w-64 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Subtotal</span>
                <span className="font-semibold">{formatCurrency(total)}</span>
              </div>
              <div className="flex justify-between px-3 py-2 rounded text-white font-bold" style={{ backgroundColor: accent }}>
                <span>TOTAL</span>
                <span>{formatCurrency(total)}</span>
              </div>
            </div>
          </div>

          {form.remarks && (
            <div className="mb-8 p-4 bg-gray-50 rounded border border-gray-100">
              <p className="text-xs uppercase font-semibold text-gray-700 mb-1">Notes</p>
              <p className="text-sm text-gray-600 whitespace-pre-line">{form.remarks}</p>
            </div>
          )}

          <div className="text-center text-xs text-gray-500 border-t pt-4">
            Thank you for considering {company.name || 'AMZ Prints'} · This quotation is valid for 15 days
            {company.website ? ` · ${company.website}` : ''}
          </div>
        </div>

        <div className="no-print mt-6 flex gap-2 px-2 pb-4">
          <Button variant="outline" onClick={() => navigate(`/quotations/${quotationId}/edit`)}>Back</Button>
          <Button
            onClick={() => printWithDocumentTitle(documentFileName({
              docType: 'Quotation',
              customerName: form.customerName,
              orderNumber: form.orderId,
            }))}
            className="text-white"
            style={{ backgroundColor: accent }}
          >
            <Printer className="h-4 w-4 mr-2" />Print
          </Button>
        </div>
      </div>
    );
  }

  return (
    <GuardedPage ref={unsaved} className="space-y-3 pb-6" data-testid="quotation-form">
      <div className="erp-page-banner erp-page-banner--shell overflow-hidden">
        <div className="h-1.5" style={{ backgroundColor: accent }} />
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="outline" size="sm" onClick={() => navigate('/quotations')}>
              <ArrowLeft className="h-4 w-4 mr-1.5" />Back
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 shrink-0" style={{ color: accent }} />
                <h1 className="text-xl sm:text-2xl font-bold truncate" style={{ color: '#24211e' }}>
                  {isEdit ? 'Edit Quotation' : 'New Quotation'}
                </h1>
              </div>
              {form.orderId && <p className="text-xs text-gray-500 mt-0.5 pl-7">{form.orderId}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {isEdit && !(['accepted'].includes(String(form.status || '').trim().toLowerCase())
              || /accept|converted/i.test(String(form.status || ''))) && (
              <Button
                variant="outline"
                size="sm"
                className="text-green-700 border-green-200 hover:bg-green-50"
                onClick={sendFollowUp}
                data-testid="quotation-followup-button"
              >
                <WhatsAppIcon className="h-4 w-4 mr-1.5" />
                Follow up
              </Button>
            )}
            {isEdit && (
              <Button variant="outline" size="sm" onClick={() => navigate(`/quotations/${quotationId}/print`)}>
                <Printer className="h-4 w-4 mr-1.5" />Print
              </Button>
            )}
            {form.madeOrder ? (
              <Button variant="outline" size="sm" onClick={() => navigate(`/orders/${form.madeOrder.id}/edit`)} title={form.madeOrder.orderId} data-testid="quotation-open-order">
                <ClipboardList className="h-4 w-4 mr-1.5" />Open order
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled={saving} onClick={convertToOrder} data-testid="quotation-make-order">
                <ShoppingCart className="h-4 w-4 mr-1.5" />Make order
              </Button>
            )}
            <Button size="sm" disabled={saving} onClick={handleSave} className="text-white" style={{ backgroundColor: accent }}>
              <Save className="h-4 w-4 mr-1.5" />{saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-1 border-orange-100/80 shadow-sm rounded-2xl">
          <CardHeader className="py-3"><CardTitle className="text-base">Customer</CardTitle></CardHeader>
          <CardContent className="pt-0 space-y-3">
            <CustomerPicker
              customers={customers}
              customerId={form.customerId}
              customerName={form.customerName}
              customerPhone={form.customerPhone}
              customerEmail={form.customerEmail}
              customerAddress={form.customerAddress}
              accent={accent}
              onCustomersChange={(c) => setCustomers((prev) => [c, ...prev.filter((x) => x.id !== c.id)])}
              onChange={(next) => setForm((prev) => ({ ...prev, ...next }))}
            />
            <div>
              <Label className="text-xs font-semibold uppercase tracking-wide text-gray-500">Status</Label>
              <Select value={form.status || 'Draft'} onValueChange={(v) => setForm((prev) => ({ ...prev, status: v }))}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Draft">Draft</SelectItem>
                  <SelectItem value="Sent">Sent</SelectItem>
                  <SelectItem value="Accepted">Accepted</SelectItem>
                  <SelectItem value="Rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 border-orange-100/80 shadow-sm rounded-2xl">
          <CardHeader className="py-3">
            <CardTitle className="text-base">Print jobs and items</CardTitle>
            <p className="text-xs text-gray-600">The customer sees only the note, size, quantity and rate of a print job. No stock is used until the order is made.</p>
          </CardHeader>
          <CardContent className="space-y-3 pt-0">
            <LineItemsEditor
              lines={form.products}
              onLines={(update) => setForm((prev) => ({ ...prev, products: update(prev.products) }))}
              catalog={catalog}
              onCatalog={setCatalog}
              vendors={vendors}
              onVendors={setVendors}
              setup={materialSetup}
              accent={accent}
              countServices
              kind="quotation"
            />

            <BillDiscount lines={form.products} onLines={(update) => setForm((prev) => ({ ...prev, products: update(prev.products) }))} />
            <div className="rounded-xl p-3 flex items-center justify-between" style={{ backgroundColor: '#FFF6ED' }}>
              <span className="text-sm font-medium text-gray-600">Quotation total</span>
              <span className="text-xl font-bold" style={{ color: accent }}>{formatCurrency(total)}</span>
            </div>

            <div>
              <Label className="text-xs">Remarks</Label>
              <Textarea
                rows={2}
                className="bg-white"
                value={form.remarks}
                onChange={(e) => setForm((prev) => ({ ...prev, remarks: e.target.value }))}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </GuardedPage>
  );
};

export default QuotationForm;
