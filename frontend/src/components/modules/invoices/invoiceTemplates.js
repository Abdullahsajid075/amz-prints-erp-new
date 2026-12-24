/** Invoice looks an admin can pick in Settings. The content is the same in all of them. */
export const INVOICE_TEMPLATES = [
  { value: 'classic', label: 'Classic', hint: 'Ruled boxes, like a printed letterhead' },
  { value: 'modern', label: 'Modern', hint: 'Soft colour panels and open space' },
  { value: 'minimal', label: 'Minimal', hint: 'Black on white, uses the least ink' },
  { value: 'bold', label: 'Bold', hint: 'Dark heading band and a strong total' },
];

export function invoiceTemplate(value) {
  return INVOICE_TEMPLATES.some((template) => template.value === value) ? value : 'bold';
}
