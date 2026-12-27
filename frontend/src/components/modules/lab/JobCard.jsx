import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, Clock, ExternalLink, ListPlus, PlayCircle, RotateCcw, StickyNote, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import CardMenu from '@/components/shared/CardMenu';
import { ORDER_STATUS, normalizeOrderStatus } from '@/utils/constants';
import { getStatusColor } from '@/utils/helpers';
import { WORK, jobPriority } from '@/utils/lab';
import { cn } from '@/lib/utils';
import { DueBadge, PriorityBadge } from './LabBadges';

/** Delivery and cancelling need the invoice and the money, so they stay on Orders. */
const LAB_STAGES = [ORDER_STATUS.RECEIVED, ORDER_STATUS.DESIGNING, ORDER_STATUS.PROOF_APPROVAL, ORDER_STATUS.PRINTING, ORDER_STATUS.READY];

const PERSON_TONE = {
  [WORK.TODO]: 'bg-slate-100 text-slate-700',
  [WORK.WORKING]: 'bg-sky-100 text-sky-900',
  [WORK.DONE]: 'bg-emerald-100 text-emerald-900',
};
const PERSON_WORD = { [WORK.TODO]: 'not started', [WORK.WORKING]: 'working', [WORK.DONE]: 'done' };

function JobLine({ line, busy, onApprove }) {
  const [open, setOpen] = useState(false);
  const inside = [...(line.materials || []), ...(line.services || [])];
  return (
    <li className="py-2 first:pt-0 last:pb-0">
      <p className="break-words text-sm font-medium leading-snug text-ink">{line.name || 'Item'}</p>
      <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-600">
        <span>Quantity <b className="text-ink">{line.quantity}</b></span>
        {line.size && <span>Size <b className="text-ink">{line.size}</b></span>}
        {line.material && <span>{line.material}</span>}
      </p>
      {line.notes && <p className="mt-0.5 break-words text-xs text-slate-600">{line.notes}</p>}
      {line.isJob && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {line.approval
            ? <span className="flex items-center gap-1 font-semibold text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" />Customer approved</span>
            : (
              <>
                <span className="flex items-center gap-1 font-semibold text-amber-800"><Clock className="h-3.5 w-3.5" />Not approved yet</span>
                <button type="button" className="min-h-8 font-semibold text-[#a73206] underline-offset-2 hover:underline disabled:opacity-50" disabled={busy} onClick={() => onApprove(line)}>Mark approved</button>
              </>
            )}
          {inside.length > 0 && (
            <button type="button" className="flex min-h-8 items-center gap-0.5 font-semibold text-slate-600 hover:text-ink" aria-expanded={open} onClick={() => setOpen(!open)}>
              Material and work<ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
            </button>
          )}
        </div>
      )}
      {open && (
        <ul className="mt-1 space-y-0.5 rounded-lg bg-slate-50 p-2 text-xs text-slate-700">
          {line.materials.map((row, i) => <li key={`m${i}`} className="flex justify-between gap-3"><span>{row.name}</span><b>{row.count} {row.unit}</b></li>)}
          {line.services.map((row, i) => <li key={`s${i}`} className="flex justify-between gap-3"><span>{row.name}</span><span>{row.vendor ? `outside, ${row.vendor}` : 'done by us'}</span></li>)}
        </ul>
      )}
    </li>
  );
}

export default function JobCard({ job, admin, canOpenOrder, busy, selected, onSelect, onAssign, onTask, onOpen, onWork, onStage, onApprove }) {
  const stage = normalizeOrderStatus(job.status);
  const mine = job.mine?.status;
  const note = job.mine?.note || (admin && job.assignees.find((person) => person.note)?.note);
  const stages = LAB_STAGES.includes(stage) ? LAB_STAGES : [stage, ...LAB_STAGES];
  return (
    <article className={cn('flex flex-col rounded-xl border bg-white p-3 shadow-sm', selected && 'ring-2 ring-orange-400')} data-testid={`lab-job-${job.orderId}`}>
      <div className="flex items-start gap-2">
        {onSelect && <Checkbox className="mt-1" checked={selected} onCheckedChange={onSelect} aria-label={`Select ${job.orderId}`} />}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-bold text-ink">{job.orderId}</h3>
          <p className="truncate text-xs text-slate-600">{job.customerName}</p>
        </div>
        <CardMenu
          name={job.orderId}
          className="-mr-1.5 -mt-1.5"
          testId={`lab-menu-${job.orderId}`}
          groups={[{
            items: [
              admin && { label: job.assignees.length ? 'Change person' : 'Give to someone', icon: UserPlus, onSelect: onAssign },
              admin && { label: 'Add a task', hint: 'for this order', icon: ListPlus, onSelect: onTask },
              canOpenOrder && { label: 'Open order', icon: ExternalLink, onSelect: onOpen },
              mine === WORK.DONE && { label: 'Work is not done yet', icon: RotateCcw, onSelect: () => onWork(WORK.WORKING) },
            ],
          }]}
        />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <DueBadge date={job.deliveryDate} />
        <PriorityBadge priority={job.mine?.priority || jobPriority(job)} />
      </div>

      <ul className="my-2.5 divide-y border-y py-2">
        {job.lines.map((line, i) => <JobLine key={line.productId || i} line={line} busy={busy} onApprove={onApprove} />)}
      </ul>

      {note && <p className="mb-2 flex gap-1.5 rounded-lg bg-amber-50 p-2 text-xs text-amber-950"><StickyNote className="mt-px h-3.5 w-3.5 shrink-0" /><span className="min-w-0 break-words">{note}</span></p>}
      {job.remarks && <p className="mb-2 break-words text-xs text-slate-600"><b>Order note:</b> {job.remarks}</p>}

      {(admin || job.assignees.length > 1) && job.assignees.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {job.assignees.map((person) => (
            <span key={person.id || person.name} className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', PERSON_TONE[person.status])}>
              <b>{person.name}</b> · {PERSON_WORD[person.status]}
            </span>
          ))}
        </div>
      )}

      <div className="mt-auto space-y-2">
        <label className="flex items-center gap-2 text-xs text-slate-600">
          Stage
          <select
            className={cn('h-9 min-w-0 flex-1 rounded-lg border-0 px-2 text-xs font-semibold', getStatusColor(stage))}
            value={stage}
            disabled={busy}
            onChange={(e) => onStage(e.target.value)}
            data-testid={`lab-stage-${job.orderId}`}
          >
            {stages.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        {mine === WORK.TODO && <Button className="w-full" disabled={busy} onClick={() => onWork(WORK.WORKING)}><PlayCircle className="mr-1.5 h-4 w-4" />Start work</Button>}
        {mine === WORK.WORKING && <Button className="w-full bg-emerald-700 text-white hover:bg-emerald-800" disabled={busy} onClick={() => onWork(WORK.DONE)}><CheckCircle2 className="mr-1.5 h-4 w-4" />My work is done</Button>}
        {mine === WORK.DONE && <p className="flex items-center justify-center gap-1.5 py-2 text-sm font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" />Your work is done</p>}
        {admin && !job.assignees.length && <Button className="w-full" variant="outline" disabled={busy} onClick={onAssign} data-testid={`lab-give-${job.orderId}`}><UserPlus className="mr-1.5 h-4 w-4" />Give to someone</Button>}
      </div>
    </article>
  );
}
