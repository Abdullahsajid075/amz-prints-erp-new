import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { productsAPI, quotationsAPI } from '@/services/api';
import { formatCurrency, formatDate } from '@/utils/helpers';
import { sortBy } from '@/utils/sortBy';
import FilterToggle from '@/components/shared/FilterToggle';
import SortBar from '@/components/shared/SortBar';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { openWhatsAppChat } from '@/services/notifications';
import { quotationFollowUpMessage } from '@/utils/whatsappMessages';
import { makeOrderFromQuotation } from '@/utils/quotationOrder';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { Plus, Search, Eye, Edit, Trash2, Printer, FileText, ShoppingCart, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';

const QUOTATION_SORT_OPTS = [
  { value: 'date', label: 'Date' },
  { value: 'orderId', label: 'Quote #' },
  { value: 'customerName', label: 'Customer' },
  { value: 'totalAmount', label: 'Amount' },
  { value: 'status', label: 'Status' },
];

const Quotations = () => {
  const navigate = useNavigate();
  const { primary, company } = useBrand();
  const { canAccessModule } = useAuth();
  const [making, setMaking] = useState(false);
  const [quotations, setQuotations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'date', dir: 'desc' });

  const fetchQuotations = useCallback(async () => {
    setLoading(true);
    try {
      const res = await quotationsAPI.getAll();
      setQuotations(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load quotations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchQuotations();
  }, [fetchQuotations]);

  const filtered = quotations.filter((q) => {
    if (!search) return true;
    const s = search.toLowerCase();
    return (
      String(q.orderId || '').toLowerCase().includes(s) ||
      String(q.customerName || '').toLowerCase().includes(s) ||
      String(q.customerPhone || '').toLowerCase().includes(s)
    );
  });

  const sorted = useMemo(() => sortBy(filtered, sort, {
    date: (q) => q.date || '',
    orderId: (q) => q.orderId || q.quotationId || '',
    quotationId: (q) => q.orderId || q.quotationId || '',
    customerName: (q) => q.customerName || '',
    totalAmount: (q) => Number(q.totalAmount || 0),
    status: (q) => q.status || '',
  }), [filtered, sort]);

  const sendFollowUp = async (q) => {
    try {
      const status = String(q?.status || '').trim().toLowerCase();
      if (status === 'accepted' || status.includes('accept') || status.includes('converted')) {
        toast.message('Quotation already accepted — follow-up not needed');
        return;
      }
      const full = q.customerPhone ? q : (await quotationsAPI.getById(q.id)).data;
      const phone = full?.customerPhone || '';
      if (!phone) {
        toast.error('Customer phone missing — add phone to follow up');
        return;
      }
      const msg = quotationFollowUpMessage({
        name: full.customerName,
        quoteNo: full.orderId || full.quotationId || full.id,
        total: full.totalAmount,
        companyName: company?.name,
      });
      const result = openWhatsAppChat(phone, msg);
      if (!result.ok) toast.error('Could not open WhatsApp');
      else toast.message('Follow-up opened — tap Send');
    } catch (err) {
      console.error(err);
      toast.error('Failed to open follow-up');
    }
  };

  const makeOrder = async (q) => {
    if (making) return;
    setMaking(true);
    try {
      const [{ data: full }, { data: catalog }] = await Promise.all([quotationsAPI.getById(q.id), productsAPI.getForPicker()]);
      const { order, already } = await makeOrderFromQuotation(full, Array.isArray(catalog) ? catalog : []);
      if (already) toast.message(`Order ${order.orderId} was already made from this quotation`);
      else toast.success(`Order ${order.orderId} made. Add the delivery date and save.`);
      if (order.jobNotice) toast.warning(order.jobNotice);
      if (canAccessModule('orders')) navigate(`/orders/${order.id}/edit`);
      else fetchQuotations();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || err.message || 'Could not make the order');
    } finally {
      setMaking(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this quotation?')) return;
    try {
      await quotationsAPI.delete(id);
      toast.success('Quotation deleted');
      fetchQuotations();
    } catch {
      toast.error('Failed to delete');
    }
  };

  const handlePrint = async (q) => {
    try {
      const res = await quotationsAPI.getById(q.id);
      const full = res.data;
      navigate(`/quotations/${full.id}/print`);
    } catch {
      toast.error('Failed to open print view');
    }
  };

  return (
    <div className="space-y-6" data-testid="quotations-page">
      <div className="erp-page-banner flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold" style={{ color: '#24211e' }}>Quotations</h1>
          <p className="text-gray-600 mt-1">Create quotes, follow up, convert to orders, print</p>
        </div>
        <Button
          onClick={() => navigate('/quotations/new')}
          className="text-white"
          style={{ backgroundColor: primary || '#c84208' }}
          data-testid="create-quotation-button"
        >
          <Plus className="h-4 w-4 mr-2" />
          New Quotation
        </Button>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="erp-filters flex flex-col sm:flex-row gap-3 items-end">
            <div className="relative flex-1 max-w-md w-full">
              <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
              <Input
                className="pl-10"
                placeholder="Search by ID, customer, phone..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                data-testid="quotation-search"
              />
            <FilterToggle />
            </div>
            <SortBar value={sort} onChange={setSort} options={QUOTATION_SORT_OPTS} className="w-full sm:w-auto sm:min-w-[280px]" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <p className="text-center py-10 text-gray-500">Loading...</p>
          ) : sorted.length === 0 ? (
            <p className="text-center py-10 text-gray-500">No quotations yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm max-md:block">
                <thead className="max-md:hidden">
                  <tr className="border-b bg-gray-50">
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Quote #</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Customer</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600 hidden md:table-cell">Date</th>
                    <th className="text-right py-2 px-3 text-xs uppercase font-semibold text-gray-600">Amount</th>
                    <th className="text-left py-2 px-3 text-xs uppercase font-semibold text-gray-600">Status</th>
                    <th className="text-right py-2 px-3 text-xs uppercase font-semibold text-gray-600">Actions</th>
                  </tr>
                </thead>
                <tbody className="max-md:block">
                  {sorted.map((q) => (
                    <tr key={q.id} className="border-b hover:bg-orange-50/40 max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:px-3 max-md:py-2.5 max-md:[&>td]:!p-0" data-testid={`quotation-row-${q.id}`}>
                      <td className="py-2.5 px-3 font-semibold max-md:order-3 max-md:text-xs max-md:text-slate-500">{q.orderId}<span className="md:hidden"> · {formatDate(q.date)}</span></td>
                      <td className="py-2.5 px-3 max-md:order-1">
                        <div className="font-medium">{q.customerName}</div>
                        <div className="text-xs text-gray-500">{q.customerPhone}</div>
                      </td>
                      <td className="py-2.5 px-3 text-gray-600 hidden md:table-cell">{formatDate(q.date)}</td>
                      <td className="py-2.5 px-3 text-right font-bold max-md:order-2 max-md:self-start" style={{ color: primary || '#c84208' }}>
                        {formatCurrency(q.totalAmount)}
                      </td>
                      <td className="py-2.5 px-3 max-md:order-4 max-md:text-right">
                        <Badge variant="outline">{q.status || 'Draft'}</Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right max-md:order-5 max-md:col-span-2 max-md:mt-1">
                        <div className="flex items-center gap-1 justify-end">
                          <Button size="sm" variant="outline" onClick={() => navigate(`/quotations/${q.id}/edit`)}><Eye className="h-3 w-3" />View</Button>
                          <CardMenu
                            name={q.orderId}
                            testId={`quotation-menu-${q.id}`}
                            groups={[
                              {
                                items: [
                                  q.madeOrder
                                    ? { label: 'Open order', icon: ClipboardList, hint: q.madeOrder.orderId, onSelect: () => navigate(`/orders/${q.madeOrder.id}/edit`), testId: `quotation-open-order-${q.id}` }
                                    : { label: 'Make order', icon: ShoppingCart, hint: 'Same jobs and prices', disabled: making, onSelect: () => makeOrder(q), testId: `quotation-make-order-${q.id}` },
                                  { label: 'Edit quotation', icon: Edit, onSelect: () => navigate(`/quotations/${q.id}/edit`) },
                                  { label: 'Print quotation', icon: Printer, hint: 'A4 page', onSelect: () => handlePrint(q) },
                                  !/accept|converted/i.test(String(q.status || '')) && { label: 'Follow up', icon: WhatsAppIcon, iconClass: 'text-green-600', hint: 'WhatsApp', onSelect: () => sendFollowUp(q), testId: `quotation-followup-${q.id}` },
                                ],
                              },
                              { items: [{ label: 'Delete quotation', icon: Trash2, danger: true, onSelect: () => handleDelete(q.id) }] },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {!loading && sorted.length === 0 && (
        <div className="text-center">
          <FileText className="h-10 w-10 mx-auto text-gray-300 mb-2" />
        </div>
      )}
    </div>
  );
};

export default Quotations;
