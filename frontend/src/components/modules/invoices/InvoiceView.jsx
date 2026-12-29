import AppLoader from '@/components/shared/AppLoader';
import InvoiceDocument from './InvoiceDocument';
import InvoiceOrderProgress from '../tracking/InvoiceOrderProgress';
import React, { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { customersAPI, invoicesAPI } from '@/services/api';
import { notifyOrderEvent, openBlankWhatsAppTab } from '@/services/notifications';
import { lookupCustomerPhone, firstPhone } from '@/utils/notifyPhone';
import { invoiceOrderIds } from '@/utils/helpers';
import { documentFileName, printIsolatedNode } from '@/utils/printHelpers';
import { useBrand } from '@/context/BrandContext';
import { getLiveSnapshot } from '@/hooks/useLiveRefresh';
import { ArrowLeft, Printer, Copy, Download, CheckCircle2, Edit } from 'lucide-react';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { toast } from 'sonner';

const InvoiceView = ({ isPublic = false }) => {
  const navigate = useNavigate();
  const { invoiceId, shareToken } = useParams();
  const { brand, company, primary } = useBrand();
  // Opened from the invoice list: show that copy at once while the latest one loads.
  const [invoice, setInvoice] = useState(() => (isPublic
    ? null
    : getLiveSnapshot('invoices')?.value.find((inv) => String(inv.id) === String(invoiceId)) || null));
  const [loading, setLoading] = useState(!invoice);
  const [accountDue, setAccountDue] = useState(0);
  // Print chosen from the invoice list's menu: wait for the latest invoice and dues, then print once.
  const { state: openedWith } = useLocation();
  const [printPending, setPrintPending] = useState(!isPublic && !!openedWith?.print);
  const [latestLoaded, setLatestLoaded] = useState(false);
  const [duesLoaded, setDuesLoaded] = useState(false);

  const accent = primary || '#c84208';

  function pendingBalance() {
    return Math.max(0, Number(invoice?.totalAmount || 0) + Number(invoice?.previousBalance || 0) - Number(invoice?.paidAmount || 0));
  }

  const load = useCallback(async () => {
    try {
      const invRes = isPublic
        ? await invoicesAPI.getByToken(shareToken)
        : await invoicesAPI.getById(invoiceId);
      const data = invRes.data;
      if (!data || data.message || (!data.id && !data.invoiceNumber)) {
        setInvoice(null);
        return;
      }
      setInvoice(data);
      setLatestLoaded(true);
    } catch (err) {
      console.error('Failed to load invoice', err);
      toast.error('Failed to load invoice');
    } finally {
      setLoading(false);
    }
  }, [invoiceId, shareToken, isPublic]);

  useEffect(() => {
    load();
  }, [load]);

  // What the customer still owes on other bills. Shown to staff and on the print, never added to this invoice.
  const customerId = invoice?.customerId || '';
  const ownBalance = pendingBalance();
  useEffect(() => {
    setAccountDue(0);
    setDuesLoaded(false);
    if (isPublic || !customerId || customerId === 'cust_walkin') {
      setDuesLoaded(true);
      return undefined;
    }
    let cancelled = false;
    customersAPI.getById(customerId)
      .then((res) => { if (!cancelled) setAccountDue(Number(res.data?.outstanding) || 0); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setDuesLoaded(true); });
    return () => { cancelled = true; };
  }, [isPublic, customerId, ownBalance]);

  const handlePrint = () => {
    const title = documentFileName({
      docType: 'Invoice',
      customerName: invoice.customerName,
      orderNumber: invoice.orderId || invoice.invoiceNumber,
    });
    printIsolatedNode('printable-invoice', title, { footer: invoice.invoiceNumber || invoice.invoiceNo });
  };

  useEffect(() => {
    if (!printPending || !latestLoaded || !duesLoaded) return;
    setPrintPending(false);
    // Drop the request from history, so a reload or Back does not print again.
    navigate('.', { replace: true, state: null });
    handlePrint();
  });

  const copyShareLink = () => {
    const link = `${window.location.origin}/invoice/${invoice.shareToken}`;
    navigator.clipboard.writeText(link);
    toast.success('Shareable link copied!');
  };


  const shareOnWhatsApp = async () => {
    const pendingWindow = openBlankWhatsAppTab();
    const bal = pendingBalance();
    const phone = await lookupCustomerPhone({
      phone: firstPhone(invoice.customerPhone, invoice.phone),
      customerId: invoice.customerId,
      customerName: invoice.customerName,
    });
    if (!phone) {
      if (pendingWindow && !pendingWindow.closed) {
        try { pendingWindow.close(); } catch { /* ignore */ }
      }
      toast.error('Customer phone missing — WhatsApp not sent');
      return;
    }
    const result = await notifyOrderEvent({
      event: 'invoice_generated',
      order: {
        customerName: invoice.customerName,
        customerPhone: phone,
        orderId: invoice.orderId,
        totalAmount: invoice.totalAmount,
        balanceAmount: bal,
      },
      invoice: { ...invoice, customerPhone: phone, balanceAmount: bal, paidAmount: invoice.paidAmount || 0 },
      openWhatsApp: true,
      forceWhatsApp: true,
      pendingWindow,
    });
    if (result?.whatsappOpened) toast.message('WhatsApp opened — tap Send for invoice + pending payment');
    else toast.error('WhatsApp did not open — allow popups and check the phone number');
  };

  const sendReminder = async () => {
    const bal = pendingBalance();
    if (!(bal > 0)) {
      toast.error('No pending balance');
      return;
    }
    const pendingWindow = openBlankWhatsAppTab();
    const phone = await lookupCustomerPhone({
      phone: firstPhone(invoice.customerPhone, invoice.phone),
      customerId: invoice.customerId,
      customerName: invoice.customerName,
    });
    if (!phone) {
      if (pendingWindow && !pendingWindow.closed) {
        try { pendingWindow.close(); } catch { /* ignore */ }
      }
      toast.error('Customer phone missing');
      return;
    }
    const result = await notifyOrderEvent({
      event: 'payment_reminder',
      order: {
        customerName: invoice.customerName,
        customerPhone: phone,
        orderId: invoice.orderId,
        totalAmount: invoice.totalAmount,
        balanceAmount: bal,
      },
      invoice: { ...invoice, customerPhone: phone, balanceAmount: bal, paidAmount: invoice.paidAmount || 0 },
      openWhatsApp: true,
      forceWhatsApp: true,
      pendingWindow,
    });
    if (result?.whatsappOpened) toast.success('Payment reminder opened on WhatsApp — tap Send');
    else toast.error('WhatsApp did not open — allow popups and check the phone number');
  };

  if (loading) {
    return <AppLoader label="Loading invoice" />;
  }

  if (!invoice) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-50">Invoice not found.</div>;
  }

  const verifyUrl = `${window.location.origin}/invoice/${invoice.shareToken}`;
  const websiteUrl = (() => {
    const raw = String(company?.website || 'https://amzprints.com').trim() || 'https://amzprints.com';
    return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  })();
  const balance = pendingBalance();
  const otherDue = /cancel|void/i.test(String(invoice.status || '')) ? 0 : Math.max(0, accountDue - balance);
  const linkedOrders = invoiceOrderIds(invoice);

  return (
    <div className={isPublic ? 'min-h-screen bg-gray-100 py-6' : 'space-y-4'}>
      {!isPublic && (
        <div className="erp-page-banner flex flex-wrap items-center justify-between gap-3 no-print">
          <Button variant="outline" onClick={() => navigate('/invoices')} data-testid="back-invoices-button">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Invoices
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => navigate(`/invoices/${invoice.id}/edit`)} data-testid="edit-invoice-button">
              <Edit className="h-4 w-4 mr-2" />
              Edit
            </Button>
            <Button variant="outline" onClick={copyShareLink} data-testid="copy-link-button">
              <Copy className="h-4 w-4 mr-2" />
              Copy Link
            </Button>
            <Button variant="outline" onClick={shareOnWhatsApp} className="text-green-700" data-testid="whatsapp-share-button">
              <WhatsAppIcon className="h-4 w-4 mr-2" />
              WhatsApp
            </Button>
            {balance > 0 && !/cancel|void/i.test(String(invoice.status || '')) && (
              <Button onClick={() => navigate('/invoices?recordPayment=' + encodeURIComponent(invoice.id))} data-testid="record-invoice-payment">
                Record Payment
              </Button>
            )}
            {balance > 0 && (
              <Button variant="outline" onClick={sendReminder} data-testid="remind-invoice-button">
                <WhatsAppIcon className="h-4 w-4 mr-2" />
                Reminder
              </Button>
            )}
            <Button onClick={handlePrint} style={{ backgroundColor: accent }} className="text-white" data-testid="print-invoice-button">
              <Printer className="h-4 w-4 mr-2" />
              Print / PDF
            </Button>
          </div>
        </div>
      )}

      {isPublic && (
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3 mb-4 px-4 no-print">
          <Badge className="bg-green-100 text-green-800 px-3 py-1">
            <CheckCircle2 className="h-3 w-3 mr-1 inline" />
            Verified Invoice
          </Badge>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handlePrint}>
              <Download className="h-4 w-4 mr-2" />
              Download PDF
            </Button>
          </div>
        </div>
      )}

      {isPublic && linkedOrders.length > 0 && <InvoiceOrderProgress orderIds={linkedOrders} progress={invoice.linkedOrderProgress} />}

      <InvoiceDocument
        id="printable-invoice"
        invoice={invoice}
        // The customer's copy brings its own stamp and signature: the public company details have none.
        company={isPublic ? { ...company, stamp: invoice.companyStamp, signature: invoice.companySignature } : company}
        theme={brand?.theme}
        settings={brand?.invoice}
        balance={balance}
        otherDue={otherDue}
        verifyUrl={verifyUrl}
        websiteUrl={websiteUrl}
      />
    </div>
  );
};

export default InvoiceView;
