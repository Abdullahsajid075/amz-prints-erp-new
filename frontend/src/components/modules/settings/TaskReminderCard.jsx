import React, { useEffect, useState } from 'react';
import { AlarmClock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { taskRemindersAPI } from '@/services/api';

const when = (at) => new Date(at).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Who is emailed when an internal task is not done by its deadline. */
export default function TaskReminderCard({ notifications, onChange }) {
  const [status, setStatus] = useState(null);
  useEffect(() => { taskRemindersAPI.status().then((res) => setStatus(res.data), () => { /* the switch still works */ }); }, []);
  const enabled = notifications.taskReminders !== false;
  const last = status?.last;
  return (
    <Card data-testid="task-reminder-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><AlarmClock className="h-5 w-5" />Reminder for late tasks</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="task-reminders" className="text-sm">Email the admin when a task is not done by its deadline</Label>
          <Switch id="task-reminders" checked={enabled} onCheckedChange={(on) => onChange('taskReminders', on)} />
        </div>
        <div>
          <Label htmlFor="task-reminder-email">Send it to</Label>
          <Input id="task-reminder-email" className="mt-1" type="email" disabled={!enabled} placeholder={status?.from || 'Email address'} value={notifications.taskReminderEmail || ''} onChange={(e) => onChange('taskReminderEmail', e.target.value.trim())} />
          <p className="mt-1 text-xs text-gray-500">{status?.from ? `Empty means ${status.from}. ` : ''}Admins also see the reminder on the open ERP.</p>
        </div>
        {status && !status.configured && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Email is not set up on the server, so reminders only show on the open ERP.</p>}
        {last && (
          <p className={`text-xs ${last.error ? 'text-red-700' : 'text-gray-600'}`}>
            Last reminder: {when(last.at)}, {last.count} {last.count === 1 ? 'task' : 'tasks'}, to {last.to}. {last.error ? `Not sent: ${last.error} It will be tried again.` : 'Sent.'}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
