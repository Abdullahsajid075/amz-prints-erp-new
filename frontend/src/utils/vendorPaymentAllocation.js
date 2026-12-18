export function vendorPaymentRequestId() {
  if (typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function toPaymentCents(value) {
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(String(value).trim());
  if (!match) return 0;
  const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : 0;
}

// The API supplies purchases in oldest-first order. Prefer a full exact match.
export function allocateVendorPayment(purchases, amountCents) {
  const pending = [...purchases];
  const allocations = [];
  let remaining = amountCents;
  while (remaining > 0 && pending.length) {
    const exact = pending.findIndex((purchase) => purchase.dueCents === remaining);
    const [purchase] = pending.splice(Math.max(0, exact), 1);
    const applied = Math.min(remaining, purchase.dueCents);
    allocations.push({
      id: purchase.id,
      number: purchase.number,
      amountCents: applied,
      beforeCents: purchase.dueCents,
    });
    remaining -= applied;
  }
  return allocations;
}
