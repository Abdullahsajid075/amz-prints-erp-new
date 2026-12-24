import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { formatCurrency, formatDate, invoiceLineItems, invoiceOrderIds } from '@/utils/helpers';
import { BRAND_BLACK, BRAND_ORANGE, inkColor, textColorOn } from '@/utils/brandColors';
import { code128Widths } from '@/utils/code128';
import { ERP_LEGAL_NAME } from '@/utils/erpApps';
import { paymentQrAccountName, paymentQrUrl, shouldShowPaymentQr } from '@/utils/paymentQr';
import { moneyPKR } from '@/utils/printHelpers';
import { invoiceTemplate } from './invoiceTemplates';
import './InvoiceDocument.css';

function InvoiceBarcode({ value }) {
  let x = 0;
  const bars = [...code128Widths(value)].map((width, i) => {
    const bar = i % 2 === 0 ? <rect key={i} x={x} width={width} height="20" /> : null;
    x += Number(width);
    return bar;
  });
  return (
    <svg className="inv-barcode" viewBox={`0 0 ${x} 20`} preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-label={`Barcode ${value}`}>
      {bars}
    </svg>
  );
}

const Line = ({ label, amount, className = '', testId }) => (
  <div className={`inv-line ${className}`} data-testid={testId}><span>{label}</span><strong>{formatCurrency(amount)}</strong></div>
);

const quantityText = (quantity) => (Number.isFinite(Number(quantity)) ? Number(quantity).toLocaleString('en-PK') : quantity);

/** The invoice or quotation customers receive: on screen, on the shared link, and on A4 paper or PDF. */
export default function InvoiceDocument({
  id, type = 'invoice', invoice, company = {}, theme = {}, settings = {}, balance = 0, otherDue = 0, verifyUrl = '', websiteUrl = '',
}) {
  const quotation = type === 'quotation';
  const template = invoiceTemplate(settings.template);
  const items = invoiceLineItems(invoice);
  const orders = invoiceOrderIds(invoice);
  const number = invoice.invoiceNumber || invoice.invoiceNo;
  const status = String(invoice.status || '');
  const cancelled = /cancel|void/i.test(status);
  const paid = !cancelled && /^paid$/i.test(status) && balance <= 0.009;

  const name = company.name || ERP_LEGAL_NAME;
  const signatory = String(company.authorizedSignatory || '').trim() || 'Authorized Person';
  const showQR = settings.showQR !== false;
  const showStamp = settings.showStamp !== false && Boolean(company.stamp);
  const showSignature = settings.showSignature !== false;
  const showPayment = !quotation && !cancelled && shouldShowPaymentQr(balance, company);
  const showVerify = showQR && Boolean(invoice.shareToken);
  const showWebsite = showQR && Boolean(websiteUrl) && paid;
  // The heading is printed already; saved terms often repeat it as their first line.
  const terms = String(settings.terms || (quotation ? '' : 'Payment due within 30 days. All disputes subject to local jurisdiction.'))
    .replace(/^\s*terms\s*(&|and)\s*conditions\s*:?\s*\n+/i, '').trim();

  const accent = theme.primary || BRAND_ORANGE;
  const ink = inkColor(theme.secondary, BRAND_BLACK);
  // Minimal is always black on white, whatever the theme.
  const colors = template === 'minimal' ? undefined : { '--inv-accent': accent, '--inv-on-accent': textColorOn(accent), '--inv-ink': ink };

  let headline = { label: 'Balance due', value: formatCurrency(balance), note: invoice.dueDate ? `Due by ${formatDate(invoice.dueDate)}` : '' };
  if (quotation) {
    // Terms usually say how long a quotation holds; the default is for terms that do not.
    headline = { label: 'Total', value: formatCurrency(invoice.totalAmount), note: /\bvalid/i.test(terms) ? '' : 'Valid for 15 days' };
  } else if (cancelled) headline = { label: 'Status', value: 'Cancelled', note: 'No payment is due' };
  else if (paid) headline = { label: 'Status', value: 'Paid in full', note: 'Thank you' };

  return (
    <article id={id} className="inv-sheet" data-testid={quotation ? 'quotation-print' : 'invoice-template'} data-template={template} style={colors}>
      <div className="inv-masthead">
        <div className="inv-brand">
          {company.logo
            ? <img className="inv-logo" src={company.logo} alt={`${name} logo`} />
            : <span className="inv-logo inv-logo-letter" aria-hidden="true">{name[0].toUpperCase()}</span>}
          <div>
            <p className="inv-company">{name}</p>
            <p className="inv-tagline">{company.tagline || 'Professional Printing & Advertising Services'}</p>
            <p className="inv-contact">
              {company.address && <span className="inv-address">{company.address}</span>}
              {[company.phone, company.email, company.website].filter(Boolean).map((line) => <span key={line}>{line}</span>)}
              {company.taxId && <span>Tax ID {company.taxId}</span>}
            </p>
          </div>
        </div>
        <div className="inv-title">
          <h1>{quotation ? 'Quotation' : 'Invoice'}</h1>
          <p className="inv-number">{number}</p>
        </div>
      </div>

      <section className="inv-facts" aria-label="Billing details">
        <div className="inv-billto">
          <p className="inv-label">{quotation ? 'Quotation for' : 'Bill to'}</p>
          <h2>{invoice.customerName}</h2>
          {[invoice.customerAddress, invoice.customerPhone, invoice.customerEmail].filter(Boolean).map((line) => <p key={line}>{line}</p>)}
        </div>
        <dl className="inv-dates">
          <div><dt>Date</dt><dd>{formatDate(invoice.date)}</dd></div>
          {invoice.dueDate && <div><dt>Due date</dt><dd>{formatDate(invoice.dueDate)}</dd></div>}
          {!quotation && orders.length > 0 && <div><dt>{orders.length > 1 ? 'Orders' : 'Order'}</dt><dd>{orders.map((order) => <span key={order}>{order}</span>)}</dd></div>}
          {!quotation && status && !paid && !cancelled && <div><dt>Status</dt><dd>{status}</dd></div>}
        </dl>
        <div className={`inv-headline ${paid ? 'is-paid' : ''} ${cancelled ? 'is-cancelled' : ''}`}>
          <p className="inv-label">{headline.label}</p>
          <p className="inv-headline-value">{headline.value}</p>
          {headline.note && <p>{headline.note}</p>}
        </div>
      </section>

      <table className="inv-items" aria-label={quotation ? 'Quotation items' : 'Invoice items'}>
        <thead>
          <tr>
            <th scope="col" className="inv-col-no">No.</th>
            <th scope="col">Description</th>
            <th scope="col" className="inv-num inv-col-wide">Qty</th>
            <th scope="col" className="inv-num inv-col-wide">Rate (Rs)</th>
            <th scope="col" className="inv-num">Amount (Rs)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => {
            const spec = [item.size, item.material].filter(Boolean).join(' · ');
            const note = String(item.description || item.notes || '').trim();
            return (
              <tr key={index}>
                <td className="inv-col-no">{index + 1}</td>
                <td>
                  <p className="inv-item">{item.name}</p>
                  {spec && <p className="inv-detail">{spec}</p>}
                  {note && <p className="inv-detail">{note}</p>}
                  <p className="inv-detail inv-calc">{quantityText(item.quantity)} × {moneyPKR(item.rate)}</p>
                </td>
                <td className="inv-num inv-col-wide">{quantityText(item.quantity)}</td>
                <td className="inv-num inv-col-wide">{moneyPKR(item.rate)}</td>
                <td className="inv-num inv-amount">{moneyPKR(item.quantity * item.rate)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <section className="inv-summary" aria-label={quotation ? 'Quotation summary' : 'Invoice summary'}>
        <div className="inv-side">
          {showPayment && (
            <div className="inv-pay">
              <img src={paymentQrUrl(company)} alt="Payment QR code" />
              <div>
                <p className="inv-pay-title">Scan to pay</p>
                <p>{paymentQrAccountName(company)}</p>
                <p>{number}: {formatCurrency(balance)}</p>
              </div>
            </div>
          )}
          {invoice.notes && <div className="inv-text"><p className="inv-label">Notes</p><p>{invoice.notes}</p></div>}
          {terms && <div className="inv-text"><p className="inv-label">Terms and conditions</p><p>{terms}</p></div>}
        </div>
        <div className="inv-money">
          <div className="inv-totals">
            {!quotation && <Line label="Subtotal" amount={invoice.subtotal || invoice.totalAmount} />}
            {Number(invoice.discount) > 0 && <Line label="Discount" amount={-Number(invoice.discount)} />}
            {Number(invoice.tax) > 0 && <Line label={`Tax (${invoice.taxRate || 0}%)`} amount={invoice.tax} />}
            {Number(invoice.previousBalance || 0) !== 0 && <Line label="Previous balance" amount={invoice.previousBalance} />}
            <Line label="Grand total" className="inv-grand" amount={Number(invoice.totalAmount || 0) + Number(invoice.previousBalance || 0)} />
            {!quotation && <Line label="Paid" amount={invoice.paidAmount || 0} />}
            {!quotation && !cancelled && <Line label="Balance due" className={`inv-due ${paid ? 'is-paid' : ''}`} amount={balance} />}
            {otherDue > 0.009 && <Line label="Balance on other bills" className="inv-other" amount={otherDue} testId="invoice-other-due" />}
            {otherDue > 0.009 && <Line label="Total account balance" className="inv-account" amount={balance + otherDue} />}
          </div>
          {(showStamp || showSignature) && (
            <div className="inv-auth">
              {showStamp && <img className="inv-stamp" src={company.stamp} alt="Company stamp" />}
              {showSignature && (
                <div className="inv-sign">
                  {company.signature
                    ? <img src={company.signature} alt="" />
                    : <p className="inv-sign-text" aria-hidden="true">{signatory}</p>}
                  <p className="inv-sign-name">{signatory}</p>
                  <p>Authorized signature</p>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <div className="inv-foot">
        {(showVerify || showWebsite) && (
          <div className="inv-codes">
            {showVerify && (
              <div className="inv-code">
                <QRCodeSVG value={verifyUrl} title="Invoice verification QR code" size={96} level="M" marginSize={2} />
                <p><strong>Verify this invoice</strong>Scan to see it online</p>
              </div>
            )}
            {showWebsite && (
              <div className="inv-code">
                <QRCodeSVG value={websiteUrl} title="Website QR code" size={96} level="M" marginSize={2} />
                <p><strong>Order again</strong>{company.website || websiteUrl}</p>
              </div>
            )}
          </div>
        )}
        <div className="inv-foot-end">
          {number && <InvoiceBarcode value={number} />}
          <p>{ERP_LEGAL_NAME}. Thank you for your business.</p>
        </div>
      </div>
    </article>
  );
}
