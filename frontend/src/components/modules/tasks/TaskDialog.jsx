import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { getUserDisplayName, useAuth } from '@/context/AuthContext';
import { tasksAPI } from '@/services/api';
import { PRIORITIES, TASK_STATUSES, timeOf } from '@/utils/lab';

const SELECT = 'mt-1 h-10 w-full rounded-md border bg-white px-3 text-sm';

/**
 * A new task, or `task` to change one. Mounted only while open. `start` fills in a new one.
 * Only an admin gives a task to someone else; other staff write tasks for themselves.
 */
export default function TaskDialog({ task, start, people, onClose, onSaved }) {
  const { user, hasFullAccess: admin } = useAuth();
  const from = task || start || {};
  const [form, setForm] = useState({
    title: from.title || '',
    description: from.description || '',
    assigneeId: from.assigneeId || '',
    assigneeName: from.assigneeName || '',
    priority: from.priority || 'Medium',
    status: from.status || 'Pending',
    deadline: String(from.deadline || '').slice(0, 10),
    time: timeOf(from.deadline),
  });
  const [saving, setSaving] = useState(false);
  const set = (key) => (event) => setForm((now) => ({ ...now, [key]: event.target.value }));
  const known = people.some((person) => person.id === form.assigneeId);

  const save = async () => {
    if (!form.title.trim()) {
      toast.error('Title is required');
      return;
    }
    setSaving(true);
    const { time, ...rest } = form;
    try {
      const body = {
        ...rest,
        deadline: form.deadline && time ? `${form.deadline}T${time}` : form.deadline,
        assigneeName: people.find((person) => person.id === form.assigneeId)?.name || (form.assigneeId ? form.assigneeName : ''),
        createdByName: getUserDisplayName(user),
      };
      if (task) await tasksAPI.update(task.id, body);
      else await tasksAPI.create(body);
      toast.success(task ? 'Task updated' : 'Task created');
      onSaved();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save task');
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg" data-testid="task-dialog">
        <DialogHeader>
          <DialogTitle>{task ? 'Edit task' : 'New task'}</DialogTitle>
          <DialogDescription>{admin ? 'Only the person you choose sees it in Your Tasks.' : 'A task for yourself. Your admin can see it too.'}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="task-title">Title</Label>
            <Input id="task-title" value={form.title} onChange={set('title')} placeholder="For example: make the logo" />
          </div>
          <div>
            <Label htmlFor="task-description">Description</Label>
            <Textarea id="task-description" rows={3} value={form.description} onChange={set('description')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {admin && (
              <div>
                <Label htmlFor="task-assignee">Assign to</Label>
                <select id="task-assignee" className={SELECT} value={form.assigneeId} onChange={set('assigneeId')}>
                  <option value="">Unassigned</option>
                  {form.assigneeId && !known && <option value={form.assigneeId}>{form.assigneeName || 'Earlier employee'}</option>}
                  {people.map((person) => <option key={person.id} value={person.id}>{person.name}{person.role ? ` · ${person.role}` : ''}{person.login ? '' : ' (no login)'}</option>)}
                </select>
              </div>
            )}
            <div>
              <Label htmlFor="task-deadline">Deadline</Label>
              <Input id="task-deadline" className="mt-1" type="date" value={form.deadline} onChange={set('deadline')} />
            </div>
            <div>
              <Label htmlFor="task-time">Time (optional)</Label>
              <Input id="task-time" className="mt-1" type="time" value={form.time} onChange={set('time')} disabled={!form.deadline} />
            </div>
            <div>
              <Label htmlFor="task-priority">Priority</Label>
              <select id="task-priority" className={SELECT} value={form.priority} onChange={set('priority')}>
                {PRIORITIES.map((name) => <option key={name}>{name}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="task-status">Status</Label>
              <select id="task-status" className={SELECT} value={form.status} onChange={set('status')}>
                {TASK_STATUSES.map((name) => <option key={name}>{name}</option>)}
              </select>
            </div>
          </div>
        </div>
        {admin && <p className="text-xs text-slate-600">If it is not done by the deadline, admins are reminded at once. Without a time, the deadline is the end of the day.</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save task'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
