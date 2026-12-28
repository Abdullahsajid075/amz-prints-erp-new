import React from 'react';
import { Link } from 'react-router-dom';
import { PackageCheck, Truck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { formatDate } from '@/utils/helpers';
import { isTypedLine, purchaseLineName, purchaseQuantity, upcomingLines } from '@/utils/purchaseOrder';
import purchaseDeadline from '@/utils/purchaseDeadline';

/** Everything on purchase orders that has not been received yet, soonest first. */
export default function UpcomingItems({ purchases }) {
  const { canAccessModule } = useAuth();
  const canReceive = canAccessModule('purchases');
  const rows = upcomingLines(purchases);
  const orders = new Set(rows.map((row) => row.purchase.id)).size;
  return (
    <section className="erp-panel p-3 sm:p-4" aria-labelledby="upcoming-heading" data-testid="upcoming-items">
      <h2 id="upcoming-heading" className="flex flex-wrap items-center gap-2 font-display text-lg font-bold text-ink">
        <Truck className="h-5 w-5 text-blue-700" aria-hidden="true" />Upcoming items
        {rows.length > 0 && <span className="text-sm font-normal text-gray-600">{rows.length} on {orders} {orders === 1 ? 'order' : 'orders'}</span>}
      </h2>
      {!rows.length ? <p className="mt-1 text-sm text-gray-600">Nothing is on its way. Items show here as soon as a purchase order is created.</p> : (
        <ul className="mt-2 max-h-96 divide-y divide-gray-100 overflow-y-auto">
          {rows.map(({ key, purchase, item }) => {
            const deadline = purchaseDeadline(purchase.expectedDeliveryDate, 'Submitted', Date.now());
            return (
              <li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                <div className="min-w-0 flex-1 basis-48">
                  <div className="break-words font-semibold text-ink">
                    {purchaseLineName(item)}
                    {isTypedLine(item) && <Badge className="ml-2 bg-stone-100 text-stone-700">Service / other</Badge>}
                  </div>
                  <p className="text-xs text-gray-600">{purchase.poNumber} · {purchase.vendorName || 'No vendor'}</p>
                </div>
                <p className="w-20 text-right font-bold tabular-nums text-blue-700">{purchaseQuantity(item)}</p>
                <p className="w-36 text-xs">
                  {purchase.expectedDeliveryDate ? formatDate(purchase.expectedDeliveryDate) : 'No date given'}
                  {purchase.expectedDeliveryDate && <span className={`block ${{ overdue: 'font-semibold text-red-700', soon: 'text-orange-800' }[deadline.tone] || 'text-gray-600'}`}>{deadline.label}</span>}
                </p>
                {canReceive && (
                  <Button asChild size="sm" variant="outline">
                    <Link to={`/purchases?receive=${encodeURIComponent(purchase.id)}`} aria-label={`Receive ${purchase.poNumber}`}><PackageCheck className="h-4 w-4" />Receive</Link>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
