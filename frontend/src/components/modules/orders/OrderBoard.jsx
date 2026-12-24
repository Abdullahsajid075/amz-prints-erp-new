import React from 'react';
import { useDndContext, useDraggable, useDroppable } from '@dnd-kit/core';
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

const OVER = 'ring-2 ring-orange-400';

/** Stage name and count above the board. Also a drop target, so a phone can reach every stage. */
export function StageCount({ stage, count, onClick }) {
  const { setNodeRef, isOver } = useDroppable({ id: `count-${stage}`, data: { stage } });
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      className={cn('flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left', STAGE_STYLE[stage].panel, isOver && OVER)}
    >
      <span className={cn('h-2 w-2 shrink-0 rounded-full', STAGE_STYLE[stage].dot)} />
      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink">{stage}</span>
      <span className="text-base font-bold leading-none text-ink">{count}</span>
    </button>
  );
}

export function StageColumn({ stage, count, children }) {
  const { setNodeRef, isOver } = useDroppable({ id: `column-${stage}`, data: { stage } });
  return (
    <section
      ref={setNodeRef}
      id={`order-column-${stage}`}
      aria-label={`${stage}: ${count} orders`}
      className={cn('flex max-h-[75vh] min-h-[240px] w-[260px] shrink-0 flex-col rounded-xl border', STAGE_STYLE[stage].panel, isOver && `ring-inset ${OVER}`)}
      data-testid={`order-column-${stage}`}
    >
      <h3 className="flex items-center gap-2 px-3 py-2.5 text-sm font-semibold text-ink">
        <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', STAGE_STYLE[stage].dot)} />
        <span className="min-w-0 flex-1 truncate">{stage}</span>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold">{count}</span>
      </h3>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
        {count ? children : <p className="py-6 text-center text-xs text-slate-500">Drop orders here</p>}
      </div>
    </section>
  );
}

export function DraggableOrder({ id, disabled, children }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, disabled });
  // Buttons keep their own press. A menu opened from the card sits outside it, but its events still arrive here.
  const start = (name) => (event) => {
    if (!event.currentTarget.contains(event.target) || event.target.closest('button')) return;
    listeners?.[name]?.(event);
  };
  return (
    <div
      ref={setNodeRef}
      onMouseDown={start('onMouseDown')}
      onTouchStart={start('onTouchStart')}
      onContextMenu={(event) => { if (isDragging) event.preventDefault(); }}
      className={cn('cursor-grab select-none [-webkit-touch-callout:none]', isDragging && 'opacity-35')}
    >
      {children}
    </div>
  );
}

/** Small card under the pointer. Names the stage it would land in, since a finger hides the column. */
export function DragPreview({ title, subtitle, stage }) {
  const target = useDndContext().over?.data.current?.stage || stage;
  return (
    <div className="w-[200px] rotate-2 rounded-xl border border-orange-300 bg-white p-3 shadow-xl" data-testid="order-drag-preview">
      <p className="truncate font-display text-base font-bold text-ink">{title}</p>
      <p className="truncate text-sm font-semibold text-ink">{subtitle}</p>
      <p className={cn('mt-1.5 flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold text-ink', STAGE_STYLE[target].panel)}>
        <span className={cn('h-2 w-2 shrink-0 rounded-full', STAGE_STYLE[target].dot)} />
        {target === stage ? target : `Move to ${target}`}
      </p>
    </div>
  );
}
