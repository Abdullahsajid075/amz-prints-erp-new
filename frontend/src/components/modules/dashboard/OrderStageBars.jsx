import React from 'react';

/** Vertical bars, one colour per order stage, with the count on top of each. */
export default function OrderStageBars({ bars, onSelect }) {
  const max = Math.max(1, ...bars.map((bar) => bar.count));
  return (
    <div className="flex items-stretch gap-1 sm:gap-3" data-testid="order-stage-bars">
      {bars.map((bar) => (
        <button
          key={bar.key}
          type="button"
          onClick={onSelect}
          aria-label={`${bar.label}: ${bar.count} orders`}
          data-testid={`order-stage-bar-${bar.key}`}
          className="flex min-w-0 flex-1 flex-col rounded-lg pt-1 hover:bg-slate-50 transition-colors"
        >
          <span className="flex h-44 w-full flex-col items-center justify-end border-b border-slate-200">
            <span className="mb-1 font-display text-lg sm:text-2xl font-bold leading-none text-ink">{bar.count}</span>
            <span
              className="w-8 sm:w-12 shrink-0 rounded-t transition-all duration-500"
              style={{ height: bar.count ? `${Math.max(3, (bar.count / max) * 80)}%` : 0, backgroundColor: bar.color }}
            />
          </span>
          <span className="mt-2 block w-full text-center text-[clamp(7.5px,2.4vw,10px)] sm:text-xs font-semibold leading-tight text-ink">{bar.label}</span>
          {bar.note && (
            <span className="mt-0.5 block w-full text-center text-[9px] sm:text-[11px] leading-tight text-slate-500">{bar.note}</span>
          )}
        </button>
      ))}
    </div>
  );
}
