import React from 'react';
import { CalendarClock } from 'lucide-react';
import { formatDate } from '@/utils/helpers';
import { dueInfo } from '@/utils/lab';
import { todayKey } from '@/utils/today';
import { cn } from '@/lib/utils';

const DUE_TONE = {
  late: 'bg-red-100 text-red-800',
  today: 'bg-amber-100 text-amber-900',
  soon: 'bg-amber-50 text-amber-900',
  later: 'bg-slate-100 text-slate-700',
  none: 'bg-slate-100 text-slate-600',
};

export function DueBadge({ date }) {
  const due = dueInfo(date, todayKey());
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold', DUE_TONE[due.tone])} title={due.date ? formatDate(due.date) : undefined}>
      <CalendarClock className="h-3 w-3" />{due.text}
    </span>
  );
}

/** Only what stands out is shown; normal work needs no badge. */
export function PriorityBadge({ priority }) {
  if (!['High', 'Urgent'].includes(priority)) return null;
  return (
    <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold', priority === 'Urgent' ? 'bg-red-700 text-white' : 'bg-orange-100 text-orange-900')}>{priority}</span>
  );
}
