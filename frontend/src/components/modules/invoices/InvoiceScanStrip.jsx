import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import Barcode from '@/components/shared/Barcode';
import { paymentQrUrl, shouldShowPaymentQr } from '@/utils/paymentQr';
import './InvoiceScanStrip.css';

export function InvoicePaymentCard({ invoice, company, balance, showQR, websiteUrl }) {
  const paid = /^paid$/i.test(String(invoice.status || '')) && balance <= 0.009;
  const payable = !/cancel|void/i.test(String(invoice.status || '')) && shouldShowPaymentQr(balance, company);
  const website = showQR && paid && Boolean(websiteUrl);
  if (!payable && !website) return null;

  return (
    <div className="invoice-payment-card-slot">
      <div className="invoice-scan-card">
        <strong>{payable ? 'Scan to Pay' : 'Website'}</strong>
        {payable ? (
          <img src={paymentQrUrl(company)} alt="Payment QR code" />
        ) : (
          <QRCodeSVG value={websiteUrl} title="Website QR code" size={96} level="M" marginSize={4} />
        )}
      </div>
    </div>
  );
}

export default function InvoiceScanStrip({ invoice, showQR, verifyUrl, linkedOrders }) {
  const verify = showQR && Boolean(invoice.shareToken);
  const invoiceNumber = invoice.invoiceNumber || invoice.invoiceNo;

  return (
    <section className="invoice-scan-strip" aria-label="Invoice codes">
      {verify && (
        <div className="invoice-scan-cards">
          <div className="invoice-scan-card">
            <strong>Scan to Verify</strong>
            <QRCodeSVG value={verifyUrl} title="Invoice verification QR code" size={96} level="M" marginSize={4} />
            {linkedOrders.length > 0 && <span className="invoice-scan-code">{linkedOrders.join(' · ')}</span>}
          </div>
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
