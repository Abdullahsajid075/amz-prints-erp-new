import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Copy, Download, Printer } from 'lucide-react';
import { toast } from 'sonner';
import AppLoader from '@/components/shared/AppLoader';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useBrand } from '@/context/BrandContext';
import { getPublicPurchase, purchasesAPI } from '@/services/api';
import { buildDocumentFilename } from '@/utils/documentFilename';
import { printIsolatedNode } from '@/utils/printHelpers';
import { purchaseOrderUrl, purchaseState } from '@/utils/purchaseOrder';
import PurchaseOrderDocument from './PurchaseOrderDocument';
import { sendPurchaseOrder } from './sendPurchaseOrder';

/** One purchase order as a page: for staff to print and send, and for the vendor who opens the link or scans the QR. */
export default function PurchaseOrderView({ isPublic = false }) {
  const navigate = useNavigate();
  const { purchaseId, shareToken } = useParams();
  const { brand, company } = useBrand();
  const [purchase, setPurchase] = useState(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let left = false;
    setPurchase(null);
    setProblem('');
    (isPublic ? getPublicPurchase(shareToken) : purchasesAPI.getById(purchaseId))
      .then((res) => { if (!left) setPurchase(res.data); })
      .catch((error) => {
        if (left) return;
        setProblem(error?.response?.status === 404
          ? 'This purchase order was not found. Please check the link with us.'
          : 'The purchase order could not be loaded. Check the internet and try again.');
      });
    return () => { left = true; };
  }, [isPublic, purchaseId, shareToken]);

  if (problem) {
    return (
      <div className="grid min-h-[60vh] place-items-center p-6 text-center">
        <div>
          <p className="mb-4 font-semibold text-ink">{problem}</p>
          {isPublic
            ? <Button variant="outline" onClick={() => window.location.reload()}>Try again</Button>
            : <Button variant="outline" onClick={() => navigate('/purchases')}>Back to purchases</Button>}
        </div>
      </div>
    );
  }
  if (!purchase) return <AppLoader label="Loading purchase order" />;

  const link = purchaseOrderUrl(purchase.shareToken);
  const print = () => printIsolatedNode('printable-purchase-order',
    buildDocumentFilename('Purchase Order', [purchase.poNumber, purchase.vendorName]), { footer: purchase.poNumber });
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Link copied');
    } catch {
      toast.error('The link could not be copied');
    }
  };

  return (
    <div className={isPublic ? 'min-h-screen bg-gray-100 px-3 py-6' : 'space-y-4'}>
      {isPublic ? (
        <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3">
          <Badge className="bg-green-100 px-3 py-1 text-green-800" data-testid="purchase-order-verified">
            <CheckCircle2 className="mr-1 inline h-3 w-3" />Verified purchase order
          </Badge>
          <Button variant="outline" size="sm" onClick={print}><Download className="h-4 w-4" />Download PDF</Button>
        </div>
      ) : (
        <div className="erp-page-banner no-print flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" onClick={() => navigate('/purchases')}><ArrowLeft className="h-4 w-4" />Back to purchases</Button>
          <div className="flex flex-wrap gap-2">
            {link && <Button variant="outline" onClick={copyLink}><Copy className="h-4 w-4" />Copy link</Button>}
            {purchaseState(purchase) === 'Upcoming' && <Button variant="outline" className="text-green-700" onClick={() => sendPurchaseOrder(purchase, purchase.vendorPhone, company)} data-testid="send-purchase-order">
              <WhatsAppIcon className="h-4 w-4" />Send to vendor
            </Button>}
            <Button onClick={print} data-testid="print-purchase-order"><Printer className="h-4 w-4" />Print / PDF</Button>
          </div>
        </div>
      )}
      <PurchaseOrderDocument
        id="printable-purchase-order"
        purchase={purchase}
        // The vendor's copy brings its own stamp and signature: the public company details have none.
        company={isPublic ? { ...company, stamp: purchase.companyStamp, signature: purchase.companySignature } : company}
        theme={brand?.theme}
        settings={brand?.invoice}
        verifyUrl={link}
      />
    </div>
  );
}
