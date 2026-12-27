import React, { useCallback, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, Edit, Kanban, ListTodo, PauseCircle, PlayCircle, Plus, RotateCcw, Trash2, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { useAuth } from '@/context/AuthContext';
import { labChanged, useLabData } from '@/hooks/useLab';
import { labAPI, tasksAPI } from '@/services/api';
import { dueInfo, isOpenTask, sortTasks } from '@/utils/lab';
import { todayKey } from '@/utils/today';
import { cn } from '@/lib/utils';
import TaskDialog from '../tasks/TaskDialog';
import { DueBadge, PriorityBadge } from './LabBadges';
import LabHeader from './LabHeader';

const STATUS_TONE = { Pending: 'text-amber-800', 'In Progress': 'text-sky-800', 'On Hold': 'text-slate-600', Completed: 'text-emerald-800', Cancelled: 'text-red-700' };

function TaskRow({ task, admin, own, busy, onEdit, onDelete, onStatus }) {
  const open = isOpenTask(task);
  return (
    <article className="flex flex-col gap-2 rounded-xl border bg-white p-3 shadow-sm" data-testid="lab-task">
      <div className="flex items-start gap-2">
        <h3 className={cn('min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-ink', !open && 'text-slate-500 line-through')}>{task.title}</h3>
        <CardMenu
          name={task.title}
          className="-mr-1.5 -mt-1.5"
          groups={[
            {
              items: [
                task.status === 'In Progress' && { label: 'Put on hold', icon: PauseCircle, onSelect: () => onStatus('On Hold') },
                !open && { label: 'Open it again', icon: RotateCcw, onSelect: () => onStatus('Pending') },
                own && { label: 'Edit task', icon: Edit, onSelect: onEdit },
              ],
            },
            { items: [own && { label: 'Delete task', icon: Trash2, danger: true, onSelect: onDelete }] },
          ]}
        />
      </div>
      {task.description && <p className="line-clamp-6 whitespace-pre-line break-words text-xs text-slate-600">{task.description}</p>}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {open && <DueBadge date={task.deadline} />}
        {open && <PriorityBadge priority={task.priority} />}
        <span className={cn('font-semibold', STATUS_TONE[task.status])}>{task.status}</span>
      </div>
      <p className="flex items-center gap-1 text-xs text-slate-600">
        <User className="h-3 w-3 shrink-0" />
        {admin ? task.assigneeName || 'Not given to anyone' : own ? 'Your own task' : `From ${task.createdByName || 'admin'}`}
      </p>
      {open && (task.status === 'In Progress'
        ? <Button size="sm" className="mt-auto bg-emerald-700 text-white hover:bg-emerald-800" disabled={busy} onClick={() => onStatus('Completed')}><CheckCircle2 className="mr-1.5 h-4 w-4" />Done</Button>
        : <Button size="sm" className="mt-auto" disabled={busy} onClick={() => onStatus('In Progress')}><PlayCircle className="mr-1.5 h-4 w-4" />Start</Button>)}
    </article>
  );
}

export default function YourTasks() {
  const { user, hasFullAccess: admin } = useAuth();
  const request = useCallback(async () => {
    const [tasks, people] = await Promise.all([tasksAPI.getAll(), labAPI.people()]);
    return { data: { tasks: tasks.data, people: people.data } };
  }, []);
  const { data, setData, error, reload } = useLabData(request);
  const [person, setPerson] = useState('');
  const [dialog, setDialog] = useState(null);
  const [busyId, setBusyId] = useState('');
  const [doneOpen, setDoneOpen] = useState(false);

  const { groups, done } = useMemo(() => {
    const today = todayKey();
    const shown = (data?.tasks || []).filter((task) => !person || task.assigneeId === person);
    const open = sortTasks(shown.filter(isOpenTask));
    const tone = (task) => dueInfo(task.deadline, today).tone;
    return {
      groups: [
        { label: 'Late', tasks: open.filter((task) => tone(task) === 'late') },
        { label: 'Today', tasks: open.filter((task) => tone(task) === 'today') },
        { label: 'Next', tasks: open.filter((task) => ['soon', 'later', 'none'].includes(tone(task))) },
      ].filter((group) => group.tasks.length),
      done: shown.filter((task) => !isOpenTask(task)),
    };
  }, [data, person]);

  const setStatus = async (task, status) => {
    setBusyId(task.id);
    try {
      await tasksAPI.updateStatus(task.id, status);
      setData((now) => ({ ...now, tasks: now.tasks.map((row) => (row.id === task.id ? { ...row, status } : row)) }));
      labChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update the task');
    } finally {
      setBusyId('');
    }
  };

  const remove = async (task) => {
    if (!window.confirm(`Delete task “${task.title}”?`)) return;
    try {
      await tasksAPI.delete(task.id);
      setData((now) => ({ ...now, tasks: now.tasks.filter((row) => row.id !== task.id) }));
      toast.success('Task deleted');
      labChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete task');
    }
  };

  const grid = (tasks) => (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          admin={admin}
          own={admin || task.createdBy === user?.id}
          busy={busyId === task.id}
          onEdit={() => setDialog({ task })}
          onDelete={() => remove(task)}
          onStatus={(status) => setStatus(task, status)}
        />
      ))}
    </div>
  );

  return (
    <div className="erp-page space-y-4" data-testid="lab-tasks-page">
      <LabHeader
        subtitle={admin ? 'Tasks of everyone. Each person sees only their own.' : 'The tasks given to you, and your own.'}
        actions={(
          <>
            {admin && <Button variant="outline" asChild><Link to="/tasks"><Kanban className="mr-1.5 h-4 w-4" />Board</Link></Button>}
            <Button onClick={() => setDialog({})} disabled={!data} data-testid="lab-new-task"><Plus className="mr-1 h-4 w-4" />New task</Button>
          </>
        )}
      />
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {admin && data && (
        <select className="h-10 w-full rounded-md border bg-white px-3 text-sm sm:w-64" aria-label="Show tasks of" value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Everyone</option>
          {data.people.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      )}
      {!data && !error && <p className="p-8 text-center text-slate-500">Loading tasks…</p>}
      {data && !groups.length && (
        <div className="erp-panel p-10 text-center text-slate-600">
          <ListTodo className="mx-auto mb-2 h-10 w-10 opacity-40" />
          <p>No open tasks.</p>
        </div>
      )}
      {groups.map(({ label, tasks }) => (
        <section key={label}>
          <h2 className={cn('mb-2 text-sm font-bold text-ink', label === 'Late' && 'text-red-700')}>{label} ({tasks.length})</h2>
          {grid(tasks)}
        </section>
      ))}
      {done.length > 0 && (
        <section>
          <button type="button" className="mb-2 flex min-h-10 items-center gap-1 text-sm font-bold text-slate-600" aria-expanded={doneOpen} onClick={() => setDoneOpen(!doneOpen)}>
            Finished ({done.length})<ChevronDown className={cn('h-4 w-4 transition-transform', doneOpen && 'rotate-180')} />
          </button>
          {doneOpen && grid(done.slice(0, 60))}
        </section>
      )}
      {dialog && <TaskDialog task={dialog.task} people={data.people} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); labChanged(); void reload(); }} />}
    </div>
  );
}
