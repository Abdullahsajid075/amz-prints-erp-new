import React from 'react';
import { Check, Clock, ClipboardCheck, Package, PackageCheck, Pencil, Printer, Truck, X } from 'lucide-react';
import { isCancelledOrderStatus, isPendingStatus, normalizeOrderStatus, ORDER_STATUS, ORDER_STATUS_OPTIONS } from '@/utils/constants';

const stageIcons = {
  [ORDER_STATUS.PENDING]: Clock,
  [ORDER_STATUS.RECEIVED]: Package,
  [ORDER_STATUS.DESIGNING]: Pencil,
  [ORDER_STATUS.PROOF_APPROVAL]: ClipboardCheck,
  [ORDER_STATUS.PRINTING]: Printer,
  [ORDER_STATUS.READY]: Truck,
  [ORDER_STATUS.DELIVERED]: PackageCheck,
  [ORDER_STATUS.CANCELLED]: X,
};

export default function OrderProgressTimeline({ order, heading = 'Progress' }) {
  const { status: rawStatus, orderId, kind, cancelled, timeline: supplied } = order;
  const status = cancelled || isCancelledOrderStatus(rawStatus) ? ORDER_STATUS.CANCELLED
    : isPendingStatus(rawStatus) ? ORDER_STATUS.PENDING : normalizeOrderStatus(rawStatus);
  const terminalOnly = status === ORDER_STATUS.CANCELLED || kind === 'pos';
  const includePending = status === ORDER_STATUS.PENDING || /^WEB[-_]/i.test(orderId || '');
  const steps = !terminalOnly && supplied?.length ? supplied
    : terminalOnly ? [] : ORDER_STATUS_OPTIONS
      .filter((stage) => stage !== ORDER_STATUS.CANCELLED && (includePending || stage !== ORDER_STATUS.PENDING))
      .map((stage) => ({ status: stage }));
  const active = steps.findIndex((step) => step.current || step.status === status);
  const timeline = active < 0 ? [{ status, current: true }]
    : steps.map((step, index) => ({ ...step, done: index < active, current: index === active }));

  return (
    <div className="rounded-2xl border border-orange-100 bg-white shadow-sm p-5 sm:p-6">
      <h4 className="text-sm font-semibold uppercase tracking-wider text-neutral-900 mb-4">{heading}</h4>
      <ol className="space-y-0">
        {timeline.map((step, i) => {
          const done = step.done;
          const current = step.current;
          const Icon = done ? Check : stageIcons[step.status] || Package;
          return (
            <li key={step.status} className="flex gap-4" aria-current={current ? 'step' : undefined}>
              <div className="flex w-14 shrink-0 flex-col items-center" aria-hidden="true">
                <div
                  className={`relative flex shrink-0 items-center justify-center rounded-full ${
                    current ? 'h-14 w-14 bg-[#ff6900] text-neutral-950' : done ? 'h-9 w-9 bg-neutral-950 text-[#ff6900]' : 'h-9 w-9 border border-neutral-200 bg-neutral-50 text-neutral-600'
                  }`}
                >
                  {current && <span className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#ff6900] opacity-40 motion-safe:animate-ping" />}
                  <Icon className={current ? 'h-7 w-7' : 'h-4 w-4'} />
                </div>
                {i < timeline.length - 1 && (
                  <div className={`w-0.5 flex-1 min-h-[18px] ${done ? 'bg-[#ff6900]' : 'bg-neutral-200'}`} />
                )}
              </div>
              <div className={current ? 'pb-6 pt-1' : 'pb-5 pt-1.5'}>
                <p className={current ? 'inline-block rounded-md bg-[#ff6900] px-2.5 py-1 text-base font-bold text-neutral-950' : `text-sm font-semibold ${done ? 'text-neutral-950' : 'text-neutral-600'}`}>{step.status}</p>
                {current && <p className="mt-1 text-xs text-neutral-600">Current stage</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
