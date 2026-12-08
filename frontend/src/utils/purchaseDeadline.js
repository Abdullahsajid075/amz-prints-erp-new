const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Date-only deliveries are due at the end of the business day in Pakistan. */
export default function purchaseDeadline(date, status, now) {
  if (status === 'Received') return { label: 'Received', tone: 'closed' };
  if (status === 'Cancelled' || status === 'Reversed') return { label: 'Closed', tone: 'closed' };
  if (!date) return { label: 'No deadline', tone: 'neutral' };

  const startOfDay = Date.parse(`${date}T00:00:00+05:00`);
  if (!Number.isFinite(startOfDay)) return { label: 'No deadline', tone: 'neutral' };

  const remaining = startOfDay + DAY_MS - now;
  const minutes = Math.max(1, Math.ceil(Math.abs(remaining) / MINUTE_MS));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const duration = days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;

  return remaining > 0
    ? { label: `${duration} left`, tone: remaining < DAY_MS ? 'soon' : 'neutral' }
    : { label: `${duration} overdue`, tone: 'overdue' };
}
