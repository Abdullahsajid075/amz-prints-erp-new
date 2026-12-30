import React from 'react';
import { useAuth } from '@/context/AuthContext';
import { formatCurrency } from '@/utils/helpers';
import { jobTotals } from '@/utils/jobCosting';
import { Lock } from 'lucide-react';

/** What a custom job is made of, for the order details window. */
export default function JobCostingSummary({ line }) {
  const { hasFullAccess: isAdmin } = useAuth();
  const totals = jobTotals(line.costing, line.quantity);
  return (
    <div className="mt-3 w-full basis-full space-y-1 rounded-lg border border-orange-100 bg-[#FFF9F3] p-3 text-xs" data-testid="job-costing-summary">
      <p className="flex items-center gap-1 font-semibold text-[#a73206]"><Lock className="h-3 w-3" />Costing, only staff see this</p>
      {totals.materials.map((m, i) => (
        <p key={i} className="flex justify-between gap-3">
          <span>
            {m.name}: {m.sheets} {m.unit === 'own' ? m.unitLabel : 'sheets'}
            {m.stocked !== false && m.taken < m.sheets && <span className="font-semibold text-red-700"> ({Number((m.sheets - (m.taken || 0)).toFixed(3))} not cut from stock)</span>}
          </span>
          <span>{formatCurrency(m.amount)}</span>
        </p>
      ))}
      {totals.services.map((s, i) => (
        <p key={i} className="flex justify-between gap-3">
          <span>{s.name}{s.count > 1 ? ` × ${s.count}` : ''}: {s.outside ? `${s.vendorName}, vendor bill ${formatCurrency(s.vendorTotal)}` : 'done by us'}</span>
          <span>{formatCurrency(s.amount)}</span>
        </p>
      ))}
      {totals.discount > 0 && <p className="flex justify-between gap-3"><span>Discount</span><span>-{formatCurrency(totals.discount)}</span></p>}
      {isAdmin && <p className="flex justify-between gap-3 border-t border-orange-100 pt-1 font-semibold">
        <span>Our cost {formatCurrency(totals.ownCost)}{totals.costMissing ? ' (some buying prices not entered)' : ''}</span>
        <span className={totals.profit < 0 ? 'text-red-700' : 'text-emerald-700'}>Profit {formatCurrency(totals.profit)}</span>
      </p>}
    </div>
  );
}
