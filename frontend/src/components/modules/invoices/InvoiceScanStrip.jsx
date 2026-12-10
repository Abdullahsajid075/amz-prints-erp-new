import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import Barcode from '@/components/shared/Barcode';
import { paymentQrUrl, shouldShowPaymentQr } from '@/utils/paymentQr';
import './InvoiceScanStrip.css';

export function InvoicePaymentCard({ invoice, company, balance }) {
  const payable = !/cancel|void/i.test(String(invoice.status || '')) && shouldShowPaymentQr(balance, company);
  if (!payable) return null;

  return (
    <div className="invoice-payment-card-slot">
      <div className="invoice-scan-card">
        <strong className="invoice-scan-tag invoice-scan-tag-pay">Scan to Pay</strong>
        <img src={paymentQrUrl(company)} alt="Payment QR code" />
      </div>
    </div>
  );
}

export default function InvoiceScanStrip({ invoice, balance, showQR, verifyUrl, websiteUrl, linkedOrders }) {
  const verify = showQR && Boolean(invoice.shareToken);
  const website = showQR && Boolean(websiteUrl) && balance <= 0.009 && /^paid$/i.test(String(invoice.status || ''));
  const invoiceNumber = invoice.invoiceNumber || invoice.invoiceNo;

  return (
    <section className="invoice-scan-strip" aria-label="Invoice codes">
      {(verify || website) && (
        <div className="invoice-scan-cards">
          {verify && (
            <div className="invoice-scan-card">
              <strong className="invoice-scan-tag invoice-scan-tag-verify">Scan to Verify</strong>
              <QRCodeSVG value={verifyUrl} title="Invoice verification QR code" size={96} level="M" marginSize={4} />
              {linkedOrders.length > 0 && <span className="invoice-scan-code">{linkedOrders.join(' · ')}</span>}
            </div>
          )}
          {website && (
            <div className="invoice-scan-card">
              <strong className="invoice-scan-tag invoice-scan-tag-web">Website</strong>
              <QRCodeSVG value={websiteUrl} title="Website QR code" size={96} level="M" marginSize={4} />
            </div>
          )}
        </div>
      )}
      {invoiceNumber && (
        <div className="invoice-barcode-strip">
          <Barcode value={invoiceNumber} height={26} displayValue={false} lineColor="#000" />
          <span className="invoice-scan-code">{invoiceNumber}</span>
        </div>
      )}
    </section>
  );
}
