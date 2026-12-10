import React from 'react';
import { formatDate } from '@/utils/helpers';
import { ERP_LEGAL_NAME } from '@/utils/erpApps';
import './InvoiceHeader.css';

export default function InvoiceHeader({ invoice, company, linkedOrders, balance }) {
  const title = company.name || ERP_LEGAL_NAME;
  const paid = /^paid$/i.test(String(invoice.status || '')) && balance <= 0;
  return (
    <div className="invoice-header-reference">
      <div className="top-stripe" aria-hidden="true" />
      <div className="invoice-header-inner">
        <div className="invoice-heading">
          <div className="brand-wrap">
            <div className={`emblem ${company.logo ? 'emblem-company-logo' : ''}`}>
              {company.logo ? (
                <img src={company.logo} alt={`${title} logo`} className="invoice-company-icon" />
              ) : (
                <strong>{title[0].toUpperCase()}</strong>
              )}
            </div>
            <div>
              <h1>{title}</h1>
              <p className="company-sub">Pakistan Largest Printing Company</p>
              <p className="tagline">{company.tagline || 'Professional Printing & Advertising Services'}</p>
              <p className="contact-line">{company.address}{company.address && <br />}<strong className="mono">{company.phone}</strong>{company.phone && (company.email || company.website) ? ' · ' : ''}
                {company.email}{company.email && company.website ? ' · ' : ''}<strong>{company.website}</strong>
              </p>
            </div>
          </div>
          <div className="meta">
            <div className="number"><span className="label">Invoice</span><strong>{invoice.invoiceNumber || invoice.invoiceNo}</strong></div>
            <div className="meta-details">
              <p><span>Date:</span><strong>{formatDate(invoice.date)}</strong></p>
              {invoice.dueDate && <p><span>Due date:</span><strong>{formatDate(invoice.dueDate)}</strong></p>}
              {linkedOrders.length > 0 && <p><span>Order:</span><strong className="mono">{linkedOrders.join(', ')}</strong></p>}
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
      </div>
    </div>
  );
}
