import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { formatCurrency, formatDate } from '@/utils/helpers';
import { paymentQrUrl, paymentQrAccountName, shouldShowPaymentQr } from '@/utils/paymentQr';
import { ERP_LEGAL_NAME } from '@/utils/erpApps';
import './InvoiceRedesign.css';

export default function InvoiceRedesign({
  invoice, company, items, linkedOrders, balance, terms, showStamp, showSignature, showQR, verifyUrl,
}) {
  const paid = /^paid$/i.test(String(invoice.status || '')) && balance <= 0;
  const title = company.name || ERP_LEGAL_NAME;
  const contact = [company.phone, company.email, company.website].filter(Boolean).join(' · ');
  const row = (label, amount, className = '') => (
    <div className={`line ${className}`}><span>{label}</span><strong>{formatCurrency(amount)}</strong></div>
  );

  return (
    <article id="printable-invoice" className="invoice-container invoice-redesign" data-testid="invoice-template" data-template="bold">
      <div className="top-stripe" aria-hidden="true" />
      <div className="sheet-body">
        <div className="invoice-heading">
          <div className="brand-wrap">
            <div className="emblem">
              {company.logo ? <img className="invoice-logo" src={company.logo} alt="" /> : <strong>{title[0]}</strong>}
            </div>
            <div>
              <h1>{title}</h1>
              {title !== ERP_LEGAL_NAME && <p className="company-sub">{ERP_LEGAL_NAME}</p>}
              <p className="tagline">{company.tagline || 'Professional Printing & Advertising Services'}</p>
              <p className="contact-line">{company.address}{company.address && <br />}{contact}</p>
            </div>
          </div>
          <div className="meta">
            <div className="number"><span className="label">Invoice</span><strong>{invoice.invoiceNumber}</strong></div>
            <div className="meta-details">
              <p><span>Date</span><strong>{formatDate(invoice.date)}</strong></p>
              {invoice.dueDate && <p><span>Due date</span><strong>{formatDate(invoice.dueDate)}</strong></p>}
              {linkedOrders.length > 0 && <p><span>Order</span><strong>{linkedOrders.join(', ')}</strong></p>}
            </div>
          </div>
        </div>
        <section className="customer-card" aria-label="Billing details">
          <div>
            <p className="label accent">Bill to</p><h2>{invoice.customerName}</h2>
            <address>{[invoice.customerAddress, invoice.customerPhone, invoice.customerEmail].filter(Boolean).map((line, index) => <div key={index}>{line}</div>)}</address>
          </div>
          <div className="status-box">
            <p className="label accent">Status</p><span className={`badge ${paid ? 'is-paid' : ''}`}>{invoice.status}</span>
          </div>
        </section>
        <div className="invoice-table-scroll">
          <table aria-label="Invoice items">
            <thead><tr><th scope="col">#</th><th scope="col">Description</th><th scope="col" className="amount">Qty</th><th scope="col" className="amount">Rate</th><th scope="col" className="amount">Amount</th></tr></thead>
            <tbody>{items.map((item, index) => (
              <tr key={index}>
                <td className="mono">{index + 1}</td>
                <td><p className="item-title">{item.name}</p><p className="item-note">{[item.size, item.material, item.description || item.notes].filter(Boolean).join('\n')}</p></td>
                <td className="amount">{item.quantity}</td>
                <td className="amount">{formatCurrency(item.rate)}</td>
                <td className="amount"><strong>{formatCurrency(item.quantity * item.rate)}</strong></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <section className="summary" aria-label="Invoice summary">
          <div className="left-col">
            <div className="terms">
              <p className="label">Terms &amp; Conditions</p>
              <p className="terms-copy">{terms}</p>
              {invoice.notes && <p className="terms-copy">{invoice.notes}</p>}
            </div>
            {showQR && invoice.shareToken && (
              <div className="verify-block">
                <div className="qr-1in"><QRCodeSVG value={verifyUrl} size={96} level="M" marginSize={4} /></div>
                <div className="verify-copy"><strong>Scan to verify</strong><span>Verify invoice {invoice.invoiceNumber} online.</span></div>
              </div>
            )}
            {shouldShowPaymentQr(balance, company) && (
              <div className="verify-block">
                <img className="invoice-qr" src={paymentQrUrl(company)} alt="Scan to pay" />
                <div className="verify-copy"><strong>Scan to pay</strong><span>{paymentQrAccountName(company)}</span></div>
              </div>
            )}
          </div>
          <div className="right-col">
            <div className="totals">
              {row('Subtotal', invoice.subtotal ?? invoice.totalAmount)}
              {Number(invoice.tax) > 0 && row(`Tax (${invoice.taxRate || 0}%)`, invoice.tax)}
              {Number(invoice.discount) > 0 && row('Discount', -Number(invoice.discount))}
              {Number(invoice.previousBalance || 0) !== 0 && row('Previous Balance', invoice.previousBalance)}
              {row('Grand Total', Number(invoice.totalAmount || 0) + Number(invoice.previousBalance || 0), 'grand')}
              {row('Paid Amount', invoice.paidAmount || 0)}
              {row('Balance Due', balance, `due ${paid ? 'is-settled' : ''}`)}
            </div>
            {(paid || showStamp || showSignature) && (
              <div className="auth-zone">
                {paid && <strong className="paid-stamp" style={{ border: '3px double #15803d', color: '#15803d', padding: '5px 10px', letterSpacing: '.15em' }}>PAID</strong>}
                {showStamp && company.stamp && <img className="invoice-stamp" src={company.stamp} alt="Company stamp" />}
                {showSignature && <div className="sig-box">
                  {company.signature && <img className="invoice-signature" src={company.signature} alt="" />}
                  <div className="sig-line"><p className="sig-name">{company.authorizedSignatory || 'Authorized Person'}</p><p className="sig-role">Authorized Signature</p></div>
                </div>}
              </div>
            )}
          </div>
        </section>
      </div>
      <footer>{[ERP_LEGAL_NAME, company.phone, company.website, 'Thank you for your business'].filter(Boolean).join(' · ')}</footer>
    </article>
  );
}
