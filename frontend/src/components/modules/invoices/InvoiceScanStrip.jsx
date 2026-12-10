import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import Barcode from '@/components/shared/Barcode';
import { paymentQrUrl, shouldShowPaymentQr } from '@/utils/paymentQr';
import './InvoiceScanStrip.css';

export default function InvoiceScanStrip({ invoice, company, balance, showQR, verifyUrl, websiteUrl, linkedOrders }) {
  const paid = /^paid$/i.test(String(invoice.status || '')) && balance <= 0.009;
  const payable = !/cancel|void/i.test(String(invoice.status || '')) && shouldShowPaymentQr(balance, company);
  const verify = showQR && Boolean(invoice.shareToken);
  const website = showQR && paid && Boolean(websiteUrl);
  const invoiceNumber = invoice.invoiceNumber || invoice.invoiceNo;

  return (
    <section className="invoice-scan-strip" aria-label="Invoice codes">
      {(payable || website || verify) && (
        <div className="invoice-scan-cards">
          {(payable || website) && (
            <div className="invoice-scan-card">
              <strong>{payable ? 'Scan to Pay' : 'Website'}</strong>
              {payable ? (
                <img src={paymentQrUrl(company)} alt="Payment QR code" />
              ) : (
                <QRCodeSVG value={websiteUrl} title="Website QR code" size={96} level="M" marginSize={4} />
              )}
            </div>
          )}
          {verify && (
            <div className="invoice-scan-card invoice-scan-verify">
              <strong>Scan to Verify</strong>
              <QRCodeSVG value={verifyUrl} title="Invoice verification QR code" size={96} level="M" marginSize={4} />
              {linkedOrders.length > 0 && <span className="invoice-scan-code">{linkedOrders.join(' · ')}</span>}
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
