import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { formatCurrency, formatDate } from '@/utils/helpers';
import { ERP_LEGAL_NAME } from '@/utils/erpApps';
import { moneyPKR } from '@/utils/printHelpers';
import { purchaseLineName, purchaseNotes, purchaseQuantity } from '@/utils/purchaseOrder';
import { CompanyHeading, DocumentBarcode, DocumentSignature, documentColors } from '../invoices/InvoiceDocument';
import { invoiceTemplate } from '../invoices/invoiceTemplates';
import '../invoices/InvoiceDocument.css';

/** The purchase order a vendor receives, in the invoice's design: on the shared link, on A4 paper or PDF. */
export default function PurchaseOrderDocument({ id, purchase, company = {}, theme = {}, settings = {}, verifyUrl = '' }) {
  const template = invoiceTemplate(settings.template);
  const items = purchase.items || [];
  const cancelled = /cancel|revers/i.test(purchase.status || '');
  // A price can be left for the vendor to quote.
  const priced = items.some((item) => Number(item.rate) > 0);
  const total = Number(purchase.totalAmount) || 0;
  const notes = purchaseNotes(purchase.notes);

  let headline = { label: 'Expected arrival', value: formatDate(purchase.expectedDeliveryDate) || 'To be confirmed', note: purchase.expectedDeliveryDate ? 'Please deliver by this date' : 'Please tell us your delivery date' };
  if (purchase.isBill) headline = { label: 'Received on', value: formatDate(purchase.billDate || purchase.actualDeliveryDate || purchase.purchaseDate), note: 'Quantities and rates as received' };
  if (cancelled) headline = { label: 'Status', value: 'Cancelled', note: 'Please do not supply this order' };

  return (
    <article id={id} className="inv-sheet" data-testid="purchase-order-document" data-template={template} style={documentColors(theme, template)}>
      <div className="inv-masthead">
        <CompanyHeading company={company} />
        <div className="inv-title">
          <h1>{purchase.isBill ? 'Purchase bill' : 'Purchase order'}</h1>
          <p className="inv-number">{purchase.poNumber}</p>
        </div>
      </div>

      <section className="inv-facts" aria-label="Order details">
        <div className="inv-billto">
          <p className="inv-label">Vendor</p>
          <h2>{purchase.vendorName}</h2>
          {[purchase.vendorAddress, purchase.vendorPhone].filter(Boolean).map((line) => <p key={line}>{line}</p>)}
        </div>
        <dl className="inv-dates">
          <div><dt>Order date</dt><dd>{formatDate(purchase.purchaseDate)}</dd></div>
          <div><dt>Items</dt><dd>{items.length}</dd></div>
        </dl>
        <div className={`inv-headline ${cancelled ? 'is-cancelled' : ''}`}>
          <p className="inv-label">{headline.label}</p>
          <p className="inv-headline-value">{headline.value}</p>
          <p>{headline.note}</p>
        </div>
      </section>

      <table className="inv-items" aria-label="Items">
        <thead>
          <tr>
            <th scope="col" className="inv-col-no">No.</th>
            <th scope="col">Item</th>
            <th scope="col" className="inv-num">Quantity</th>
            {priced && <th scope="col" className="inv-num inv-col-wide">Rate (Rs)</th>}
            {priced && <th scope="col" className="inv-num">Amount (Rs)</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => {
            const name = purchaseLineName(item);
            const rate = Number(item.rate) || 0;
            return (
              <tr key={index}>
                <td className="inv-col-no">{index + 1}</td>
                <td>
                  <div className="inv-pictured">
                    {item.image && <img src={item.image} alt={`Picture of ${name}`} />}
                    <p className="inv-item">{name}</p>
                  </div>
                </td>
                <td className="inv-num inv-quantity">{purchaseQuantity(item)}{item.orderedQuantity != null && item.orderedQuantity !== item.quantity && <small className="block font-normal">of {item.orderedQuantity} ordered</small>}</td>
                {priced && <td className="inv-num inv-col-wide">{rate ? moneyPKR(rate) : '—'}</td>}
                {priced && <td className="inv-num inv-amount">{rate ? moneyPKR(rate * item.quantity) : '—'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>

      <section className="inv-summary" aria-label="Order summary">
        <div className="inv-side">
          {notes && <div className="inv-text"><p className="inv-label">Message</p><p>{notes}</p></div>}
          {!cancelled && !purchase.isBill && (
            <div className="inv-text">
              <p className="inv-label">Please note</p>
              <p>{`Confirm availability and the arrival date.\nWrite ${purchase.poNumber || 'the order number'} on your bill.\nSupply the items exactly as shown.`}</p>
            </div>
          )}
        </div>
        <div className="inv-money">
          {total > 0 && (
            <div className="inv-totals">
              <div className="inv-line inv-grand"><span>{purchase.isBill ? 'Bill total' : 'Order total'}</span><strong>{formatCurrency(total)}</strong></div>
            </div>
          )}
          <DocumentSignature company={company} settings={settings} />
        </div>
      </section>

      <div className="inv-foot">
        {verifyUrl && (
          <div className="inv-codes">
            <div className="inv-code">
              <QRCodeSVG value={verifyUrl} title="Purchase order verification QR code" size={96} level="M" marginSize={2} />
              <p><strong>Verify this order</strong>Scan to see it online</p>
            </div>
          </div>
        )}
        <div className="inv-foot-end">
          {purchase.poNumber && <DocumentBarcode value={purchase.poNumber} />}
          <p>{ERP_LEGAL_NAME}</p>
        </div>
      </div>
    </article>
  );
}
