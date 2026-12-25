import { ORDER_STATUS, OPEN_ORDER_STATUSES, isSettledOrderStatus, isCancelledOrderStatus, normalizeOrderStatus } from './constants.js';

/** Same hue per stage as the orders board, in steps that stay apart for colour-blind readers. */
const STAGE_BAR = {
  [ORDER_STATUS.PENDING]: { label: 'Pending', color: '#d97706' },
  [ORDER_STATUS.RECEIVED]: { label: 'Submitted', note: 'Order Received', color: '#2563eb' },
  [ORDER_STATUS.DESIGNING]: { label: 'Designing', color: '#c084fc' },
  [ORDER_STATUS.PROOF_APPROVAL]: { label: 'Proof', note: 'Proof Approval', color: '#db2777' },
  [ORDER_STATUS.PRINTING]: { label: 'Printing', color: '#06b6d4' },
  [ORDER_STATUS.READY]: { label: 'Deliverable', note: 'Ready for Delivery', color: '#15803d' },
};

/**
 * One bar per open stage from the dashboard's `[{ name, value }]` status counts.
 * A status outside the known stages gets its own "Other" bar, so the bars always
 * add up to the undelivered total.
 */
export function orderStageBars(statusCounts = []) {
  const counts = Object.fromEntries(OPEN_ORDER_STATUSES.map((stage) => [stage, 0]));
  let other = 0;
  statusCounts.forEach(({ name, value }) => {
    const status = normalizeOrderStatus(name === 'Unknown' ? '' : name);
    if (isSettledOrderStatus(status) || isCancelledOrderStatus(status)) return;
    const stage = OPEN_ORDER_STATUSES.find((s) => s.toLowerCase() === status.toLowerCase());
    if (stage) counts[stage] += Number(value) || 0;
    else other += Number(value) || 0;
  });
  const bars = OPEN_ORDER_STATUSES.map((stage) => ({ key: stage, ...STAGE_BAR[stage], count: counts[stage] }));
  if (other) bars.push({ key: 'Other', label: 'Other', color: '#64748b', count: other });
  return bars;
}
