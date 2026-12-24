import React from 'react';
import InvoiceDocument from './InvoiceDocument';
import { INVOICE_TEMPLATES, invoiceTemplate } from './invoiceTemplates';

const SAMPLE = {
  invoiceNumber: 'INV-0001',
  shareToken: 'sample',
  date: '2026-01-05',
  dueDate: '2026-01-10',
  customerName: 'Sample Customer',
  customerAddress: 'Main Road, Mandi Bahauddin',
  customerPhone: '0300 0000000',
  orderId: 'ORD-0001',
  status: 'Partial',
  items: [
    { name: 'Visiting Cards', size: '3.5 x 2 in', material: 'Matt 350 gsm', quantity: 1000, rate: 4.5 },
    { name: 'Panaflex Banner', size: '8 x 4 ft', material: 'Star flex', quantity: 2, rate: 3200 },
    { name: 'Letterhead', size: 'A4', material: '100 gsm', quantity: 500, rate: 9 },
  ],
  subtotal: 15400,
  totalAmount: 15400,
  paidAmount: 7000,
};

/** Shows each invoice template with the company's own logo, colours and terms. */
export default function InvoiceTemplatePicker({ value, onChange, company, theme, invoiceSettings }) {
  const selected = invoiceTemplate(value);
  return (
    <div className="inv-picker" role="radiogroup" aria-label="Invoice template" data-testid="invoice-template-select">
      {INVOICE_TEMPLATES.map((template) => (
        <button
          key={template.value}
          type="button"
          role="radio"
          aria-checked={selected === template.value}
          aria-label={`${template.label}. ${template.hint}`}
          className="inv-option"
          onClick={() => onChange(template.value)}
          data-testid={`invoice-template-${template.value}`}
        >
          <span className="inv-preview" aria-hidden="true">
            <InvoiceDocument
              invoice={SAMPLE}
              company={{ ...company, showPaymentQr: invoiceSettings.showPaymentQr !== false }}
              theme={theme}
              settings={{ ...invoiceSettings, template: template.value }}
              balance={8400}
              verifyUrl="https://amzprints.com"
            />
          </span>
          <strong>{template.label}</strong>
          <small>{template.hint}</small>
        </button>
      ))}
    </div>
  );
}
