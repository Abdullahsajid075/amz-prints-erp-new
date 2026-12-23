/** Rupees for slips: 12,500 — paisa only when there are any. */
export function slipMoney(value) {
  const amount = Math.round((Number(value) || 0) * 100) / 100;
  return amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });
}
