import React from 'react';
import { ORDER_STATUS } from '@/utils/constants';
import { cn } from '@/lib/utils';

/** Light background and dot colour of each stage. */
const STAGE_STYLE = {
  [ORDER_STATUS.PENDING]: { panel: 'border-amber-200 bg-amber-50', dot: 'bg-amber-500' },
  [ORDER_STATUS.RECEIVED]: { panel: 'border-blue-200 bg-blue-50', dot: 'bg-blue-500' },
  [ORDER_STATUS.DESIGNING]: { panel: 'border-purple-200 bg-purple-50', dot: 'bg-purple-500' },
  [ORDER_STATUS.PROOF_APPROVAL]: { panel: 'border-pink-200 bg-pink-50', dot: 'bg-pink-500' },
  [ORDER_STATUS.PRINTING]: { panel: 'border-cyan-200 bg-cyan-50', dot: 'bg-cyan-500' },
  [ORDER_STATUS.READY]: { panel: 'border-green-200 bg-green-50', dot: 'bg-green-500' },
};

/** Stage button on a phone: picks which stage's orders show below. */
export function StageTab({ stage, count, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!count}
      aria-pressed={active}
      className={cn('flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left disabled:opacity-50', STAGE_STYLE[stage].panel, active && 'ring-2 ring-inset ring-orange-500')}
    >
      <span className={cn('h-2 w-2 shrink-0 rounded-full', STAGE_STYLE[stage].dot)} />
      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink">{stage}</span>
      <span className="text-base font-bold leading-none text-ink">{count}</span>
    </button>
  );
}

/** One stage with its orders right under its name. With no orders it folds to a narrow strip. */
export function StageColumn({ stage, count, shownOnPhone, children }) {
  const { panel, dot } = STAGE_STYLE[stage];
  if (!count) {
    return (
      <section
        aria-label={`${stage}: no orders`}
        className={cn('hidden min-h-[200px] w-10 shrink-0 flex-col items-center gap-2 rounded-xl border py-2.5 md:flex', panel)}
        data-testid={`order-column-${stage}`}
      >
        <span className="text-xs font-bold text-slate-500">0</span>
        <span className={cn('h-2 w-2 shrink-0 rounded-full', dot)} />
        <h3 className="whitespace-nowrap text-xs font-semibold text-slate-600 [writing-mode:vertical-rl]">{stage}</h3>
      </section>
    );
  }
  return (
    <section
      aria-label={`${stage}: ${count} orders`}
      className={cn(
        'min-w-0 flex-1 flex-col rounded-xl border md:flex md:max-h-[75vh] md:min-w-[176px] md:max-w-[340px]',
        shownOnPhone ? 'flex' : 'hidden',
        panel,
      )}
      data-testid={`order-column-${stage}`}
    >
      <h3 className="flex items-center gap-1.5 px-2.5 py-2.5 text-[13px] font-semibold text-ink">
        <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', dot)} />
        <span className="min-w-0 flex-1 truncate" title={stage}>{stage}</span>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold">{count}</span>
      </h3>
      <div className="min-h-0 flex-1 space-y-2 px-2 pb-2 md:overflow-y-auto md:px-1.5">{children}</div>
    </section>
  );
}
