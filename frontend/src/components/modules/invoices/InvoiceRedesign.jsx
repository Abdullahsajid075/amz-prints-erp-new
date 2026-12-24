import React from 'react';
import InvoiceHeader from './InvoiceHeader';
import InvoiceScanStrip, { InvoicePaymentCard } from './InvoiceScanStrip';
import { formatCurrency } from '@/utils/helpers';
import { ERP_LEGAL_NAME } from '@/utils/erpApps';
import './InvoiceRedesign.css';

export default function InvoiceRedesign({
  invoice, company, items, linkedOrders, balance, otherDue = 0, terms, showStamp, showSignature, showQR, verifyUrl, websiteUrl,
}) {
  const paid = /^paid$/i.test(String(invoice.status || '')) && balance <= 0;
  const row = (label, amount, className = '') => (
    <div className={`line ${className}`}><span>{label}</span><strong>{formatCurrency(amount)}</strong></div>
  );

  return (
    <article id="printable-invoice" className="invoice-container invoice-redesign" data-testid="invoice-template" data-template="bold">
      <InvoiceHeader invoice={invoice} company={company} linkedOrders={linkedOrders} balance={balance} />
      <div className="sheet-body">
        <div className="invoice-table-scroll">
          <table className="invoice-reference-table" aria-label="Invoice items">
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
            <div className="terms invoice-reference-terms">
              <p className="label">Terms &amp; Conditions</p>
              <p className="terms-copy">{terms}</p>
              {invoice.notes && <p className="terms-copy">{invoice.notes}</p>}
            </div>
            <InvoicePaymentCard invoice={invoice} company={company} balance={balance} />
          </div>
          <div className="right-col">
            <div className="totals invoice-reference-totals">
              {row('Subtotal', invoice.subtotal ?? invoice.totalAmount)}
              {Number(invoice.tax) > 0 && row(`Tax (${invoice.taxRate || 0}%)`, invoice.tax)}
              {Number(invoice.discount) > 0 && row('Discount', -Number(invoice.discount))}
              {Number(invoice.previousBalance || 0) !== 0 && row('Previous Balance', invoice.previousBalance, 'previous')}
              {row('Grand Total', Number(invoice.totalAmount || 0) + Number(invoice.previousBalance || 0), 'grand invoice-reference-grand')}
              {row('Paid Amount', invoice.paidAmount || 0)}
              {row('Balance Due', balance, `due invoice-reference-due ${paid ? 'is-settled' : ''}`)}
              {otherDue > 0.009 && row('Balance on other bills', otherDue, 'other-due')}
              {otherDue > 0.009 && row('Total Account Balance', balance + otherDue, 'account-due')}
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
        <InvoiceScanStrip invoice={invoice} balance={balance} showQR={showQR} verifyUrl={verifyUrl}
          websiteUrl={websiteUrl} linkedOrders={linkedOrders} />
      </div>
      <footer>{[ERP_LEGAL_NAME, company.phone, company.website, 'Thank you for your business'].filter(Boolean).join(' · ')}</footer>
    </article>
  );
}
