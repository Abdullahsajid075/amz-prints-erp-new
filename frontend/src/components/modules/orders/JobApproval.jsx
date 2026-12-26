import React from 'react';
import { Button } from '@/components/ui/button';
import { jobApprovals } from '@/utils/jobCosting';
import { CheckCircle2, Clock } from 'lucide-react';

/** The customer's approval of one print job, recorded by staff. */
export default function JobApproval({ job, locked, busy, onChange }) {
  const { approval } = job;
  return (
    <div className="mt-3 flex w-full basis-full flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-2 text-xs" data-testid={`job-approval-${job.productId}`}>
      {approval ? (
        <span className="flex items-center gap-1 font-semibold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5" />Approved
          <span className="font-normal text-gray-600">{[approval.at, approval.by].filter(Boolean).join(', ')}</span>
        </span>
      ) : (
        <span className="flex items-center gap-1 font-semibold text-amber-800"><Clock className="h-3.5 w-3.5" />Waiting for approval</span>
      )}
      {!locked && (
        <Button size="sm" variant={approval ? 'ghost' : 'outline'} className="h-8 text-xs" disabled={busy} onClick={() => onChange(!approval)}>
          {approval ? 'Take back approval' : 'Mark approved'}
        </Button>
      )}
    </div>
  );
}

/** "1 of 2 jobs approved", for an order card. */
export function JobApprovalCount({ order }) {
  const { jobs, waiting } = jobApprovals(order);
  if (!jobs.length) return null;
  return (
    <p className={`mb-1.5 flex items-center gap-1 text-[11px] font-semibold ${waiting.length ? 'text-amber-800' : 'text-emerald-800'}`} data-testid={`job-approvals-${order.id}`}>
      {waiting.length ? <Clock className="h-3 w-3 shrink-0" /> : <CheckCircle2 className="h-3 w-3 shrink-0" />}
      {jobs.length - waiting.length} of {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'} approved
    </p>
  );
}
