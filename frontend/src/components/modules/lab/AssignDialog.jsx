import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { PRIORITIES, jobPriority } from '@/utils/lab';

/** An admin chooses who gets the order, or several orders at once. Mounted only while open. */
export default function AssignDialog({ jobs, people, load, onClose, onSave }) {
  const single = jobs.length === 1 ? jobs[0] : null;
  const [chosen, setChosen] = useState(() => (single ? single.assignees.map((person) => person.id).filter(Boolean) : []));
  const [note, setNote] = useState(single?.assignees.find((person) => person.note)?.note || '');
  const [priority, setPriority] = useState(single?.assignees.length ? jobPriority(single) : 'Medium');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const openOf = new Map(load.map((row) => [row.key, row.open]));
  const shown = people.filter((person) => `${person.name} ${person.role}`.toLowerCase().includes(search.trim().toLowerCase()));
  const toggle = (id) => setChosen((list) => (list.includes(id) ? list.filter((other) => other !== id) : [...list, id]));

  const save = async () => {
    setSaving(true);
    // With several orders an empty note must not wipe the notes they already have.
    const saved = await onSave({ orderIds: jobs.map((job) => job.id), assignees: chosen, priority, ...(single || note.trim() ? { note } : {}) });
    if (!saved) setSaving(false);
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md" data-testid="lab-assign-dialog">
        <DialogHeader>
          <DialogTitle>{single ? `Give ${single.orderId} to` : `Give ${jobs.length} orders to`}</DialogTitle>
          <DialogDescription>Only the people you tick see {single ? 'this order' : 'these orders'} in their Printing Lab.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {people.length > 8 && <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a person" aria-label="Search a person" />}
          <div className="max-h-60 space-y-1 overflow-y-auto rounded-lg border p-1">
            {shown.map((person) => (
              <label key={person.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-slate-50">
                <Checkbox checked={chosen.includes(person.id)} onCheckedChange={() => toggle(person.id)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{person.name}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {person.role}{!person.login && <span className="text-amber-800">{person.role ? ' · ' : ''}No login, so they cannot see it</span>}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-slate-500">{openOf.get(person.id) || 0} open</span>
              </label>
            ))}
            {!shown.length && <p className="p-3 text-center text-sm text-slate-500">No one with this name.</p>}
          </div>
          <div>
            <Label htmlFor="lab-note">Note for them</Label>
            <Textarea id="lab-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: use the old logo" />
          </div>
          <div>
            <Label htmlFor="lab-priority">Priority</Label>
            <select id="lab-priority" className="mt-1 h-10 w-full rounded-md border bg-white px-3 text-sm" value={priority} onChange={(e) => setPriority(e.target.value)}>
              {PRIORITIES.map((name) => <option key={name}>{name}</option>)}
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving || (!chosen.length && !single?.assignees.length)} data-testid="lab-assign-save">
            {saving ? 'Saving…' : !chosen.length && single?.assignees.length ? 'Take it back' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
