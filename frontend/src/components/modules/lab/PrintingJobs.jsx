import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, RefreshCw, Search, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useLiveOrderData } from '@/context/LiveOrdersContext';
import { labChanged, useLabData } from '@/hooks/useLab';
import { labAPI, ordersAPI } from '@/services/api';
import { emailNoticeText } from '@/utils/orderEmail';
import { WORK, jobTab, jobTabs, matchesJob, sortJobs, workload } from '@/utils/lab';
import { todayKey } from '@/utils/today';
import { cn } from '@/lib/utils';
import AssignDialog from './AssignDialog';
import JobCard from './JobCard';
import LabHeader from './LabHeader';
import TaskDialog from '../tasks/TaskDialog';

const EMPTY = {
  waiting: 'Every open order is with someone.',
  given: 'No order is being worked on.',
  finished: 'No finished work is waiting for the next step.',
  todo: 'No new work for you. Orders show here when an admin gives them to you.',
  working: 'You have not started any order.',
  done: 'Your finished orders show here until they are delivered.',
};

export default function PrintingJobs() {
  const navigate = useNavigate();
  const { hasFullAccess: admin, canAccessModule } = useAuth();
  const { refresh: refreshOrders } = useLiveOrderData();
  const { data, setData, error, reload } = useLabData(labAPI.getAll);
  const [picked, setPicked] = useState('');
  const [person, setPerson] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]);
  const [giving, setGiving] = useState(null);
  const [taskFor, setTaskFor] = useState(null);
  const [busyId, setBusyId] = useState('');

  const jobs = useMemo(() => sortJobs(data?.jobs || []), [data]);
  const load = useMemo(() => workload(jobs, todayKey()), [jobs]);
  const found = useMemo(() => jobs.filter((job) => matchesJob(job, search)
    && (!person || job.assignees.some((row) => (row.id || row.name) === person))), [jobs, search, person]);
  const tabs = jobTabs(admin).map(([key, label]) => ({ key, label, jobs: found.filter((job) => jobTab(job, admin) === key) }));
  const tab = tabs.find(({ key }) => key === picked) || tabs.find((row) => row.jobs.length) || tabs[0];
  const chosen = tab.key === 'waiting' ? tab.jobs.filter((job) => selected.includes(job.id)) : [];

  const change = (id, patch) => setData((now) => ({ ...now, jobs: now.jobs.map((job) => (job.id === id ? { ...job, ...patch(job) } : job)) }));

  const run = async (job, action) => {
    setBusyId(job.id);
    try {
      await action();
      labChanged();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save. Try again.');
      void reload();
    } finally {
      setBusyId('');
    }
  };

  const setWork = (job, status) => run(job, async () => {
    const { data: mine } = await labAPI.setWork(job.id, status);
    change(job.id, (now) => ({ mine, assignees: now.assignees.map((row) => (row.id === mine.id ? mine : row)) }));
    toast.success({ [WORK.WORKING]: `${job.orderId}: work started`, [WORK.DONE]: `${job.orderId}: work done` }[status]);
  });

  const setStage = (job, status) => run(job, async () => {
    const { data: order } = await ordersAPI.updateStatus(job.id, status);
    change(job.id, () => ({ status: order.status || status }));
    refreshOrders?.();
    toast.success(`${job.orderId} → ${status}`, { description: emailNoticeText(order) || undefined });
    if (order.jobNotice) toast.warning(order.jobNotice, { duration: 12000 });
  });

  const approve = (job, line) => run(job, async () => {
    const { data: order } = await ordersAPI.approveJob(job.id, line.productId, true);
    const approvals = new Map((order.products || []).map((row) => [row.productId, row.approval]));
    change(job.id, (now) => ({ lines: now.lines.map((row) => (row.isJob ? { ...row, approval: approvals.get(row.productId) || null } : row)) }));
    refreshOrders?.();
    toast.success('Job approved');
  });

  const give = async (body) => {
    try {
      await labAPI.assign(body);
      const names = data.people.filter((row) => body.assignees.includes(row.id)).map((row) => row.name).join(', ');
      const what = body.orderIds.length === 1 ? giving[0].orderId : `${body.orderIds.length} orders`;
      toast.success(names ? `${what} given to ${names}` : `${what} taken back`);
      setGiving(null);
      setSelected([]);
      labChanged();
      refreshOrders?.();
      await reload();
      return true;
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not give the order. Try again.');
      return false;
    }
  };

  return (
    <div className="erp-page space-y-4" data-testid="lab-jobs-page">
      <LabHeader
        subtitle={admin ? 'Give each order to a person and see how far it is.' : 'The orders given to you, the most urgent first.'}
        actions={<Button variant="outline" onClick={reload}><RefreshCw className="mr-1.5 h-4 w-4" />Refresh</Button>}
      />

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {admin && load.length > 0 && (
        <section aria-label="Work with each person" className="flex gap-2 overflow-x-auto pb-1">
          {load.map((row) => (
            <button
              key={row.key}
              type="button"
              aria-pressed={person === row.key}
              onClick={() => { setPerson(person === row.key ? '' : row.key); setPicked(person === row.key ? '' : 'given'); }}
              className={cn('min-w-32 shrink-0 rounded-xl border bg-white px-3 py-2 text-left', person === row.key && 'ring-2 ring-orange-400')}
            >
              <span className="block truncate text-sm font-semibold text-ink">{row.name}</span>
              <span className="text-xs text-slate-600">{row.open} open{row.late > 0 && <b className="text-red-700"> · {row.late} late</b>}</span>
            </button>
          ))}
        </section>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div role="group" aria-label="Show" className="grid grid-cols-3 gap-1 rounded-xl border bg-white p-1 sm:flex">
          {tabs.map(({ key, label, jobs: list }) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab.key === key}
              onClick={() => setPicked(key)}
              className={cn('min-h-9 rounded-lg px-3 text-xs font-semibold sm:text-sm', tab.key === key ? 'bg-orange-100 text-[#8a2a05]' : 'text-slate-600 hover:bg-slate-100')}
              data-testid={`lab-filter-${key}`}
            >
              {label} <b>{list.length}</b>
            </button>
          ))}
        </div>
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search order, customer or job" aria-label="Search order, customer or job" />
        </div>
      </div>

      {chosen.length > 0 && (
        <div className="sticky top-[calc(var(--erp-topbar-height,0px)+.5rem)] z-20 flex items-center gap-2 rounded-xl border border-orange-300 bg-orange-50 p-2 pl-3 shadow-sm">
          <span className="flex-1 text-sm font-semibold text-ink">{chosen.length} selected</span>
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
          <Button size="sm" onClick={() => setGiving(chosen)} data-testid="lab-give-selected"><UserPlus className="mr-1.5 h-4 w-4" />Give to someone</Button>
        </div>
      )}

      {!data ? !error && <p className="p-8 text-center text-slate-500">Loading jobs…</p>
        : !tab.jobs.length ? (
          <div className="erp-panel p-10 text-center text-slate-600">
            <Printer className="mx-auto mb-2 h-10 w-10 opacity-40" />
            <p>{search || person ? 'Nothing matches here.' : EMPTY[tab.key]}</p>
          </div>
        ) : (
          <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {tab.jobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                admin={admin}
                canOpenOrder={canAccessModule('orders')}
                busy={busyId === job.id}
                selected={chosen.includes(job)}
                onSelect={tab.key === 'waiting' ? () => setSelected((list) => (list.includes(job.id) ? list.filter((id) => id !== job.id) : [...list, job.id])) : null}
                onAssign={() => setGiving([job])}
                onTask={() => setTaskFor(job)}
                onOpen={() => navigate(`/orders/${job.id}`)}
                onWork={(status) => setWork(job, status)}
                onStage={(status) => setStage(job, status)}
                onApprove={(line) => approve(job, line)}
              />
            ))}
          </div>
        )}

      {giving && <AssignDialog jobs={giving} people={data.people} load={load} onClose={() => setGiving(null)} onSave={give} />}
      {taskFor && (
        <TaskDialog
          people={data.people}
          start={{
            title: `${taskFor.orderId}: `,
            description: taskFor.lines.map((line) => `${line.name}, quantity ${line.quantity}${line.size ? `, size ${line.size}` : ''}`).join('\n'),
            assigneeId: taskFor.assignees[0]?.id || '',
            deadline: taskFor.deliveryDate,
          }}
          onClose={() => setTaskFor(null)}
          onSaved={() => { setTaskFor(null); labChanged(); }}
        />
      )}
    </div>
  );
}
