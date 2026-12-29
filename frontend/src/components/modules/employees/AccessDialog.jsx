import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { FormSection } from '@/components/ui/form-section';
import { Label } from '@/components/ui/label';
import { settingsAPI, usersAPI } from '@/services/api';
import { getAssignableModules, hasFullAccess, normalizePermissions } from '@/utils/permissions';

const MODULES = getAssignableModules();
const STANDARD_ROLES = ['Manager', 'Sales', 'Designer', 'Production', 'Accounts', 'Cashier'];
const SELECT = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';

/** What an employee may open. A new one gets the request by email; an old login gets its employee here. */
export default function AccessDialog({ employee, login, signed = true, choices = [], onClose, onSaved }) {
  const sameName = choices.filter((row) => row.name.trim().toLowerCase() === String(login?.name || '').trim().toLowerCase());
  const [employeeId, setEmployeeId] = useState(employee?.id || (sameName.length === 1 ? sameName[0].id : ''));
  const [roles, setRoles] = useState(STANDARD_ROLES);
  const [role, setRole] = useState(login?.role || (STANDARD_ROLES.includes(employee?.role) ? employee.role : ''));
  const [modules, setModules] = useState(() => normalizePermissions(login?.permissions));
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    // The roles an admin added in Settings. The standard ones stay when they cannot be read.
    settingsAPI.get().then(({ data }) => {
      const saved = (data.users?.roles || []).filter((name) => !hasFullAccess({ role: name }));
      if (saved.length) setRoles(saved);
    }).catch(() => {});
  }, []);
  const person = employee || choices.find((row) => row.id === employeeId);
  const isNew = !login;

  const toggle = (key) => setModules((now) => (now.includes(key) ? now.filter((item) => item !== key) : [...now, key]));
  // The AI Agent costs money per question, so it is only ticked by hand.
  const all = () => setModules((now) => [...new Set([...now, ...MODULES.map((mod) => mod.key).filter((key) => key !== 'assistant')])]);

  const save = async (event) => {
    event.preventDefault();
    if (!employeeId) { toast.error('Choose the employee'); return; }
    if (!role) { toast.error('Choose a role'); return; }
    setSaving(true);
    try {
      const body = { employeeId, role, permissions: modules };
      const { data } = isNew ? await usersAPI.create(body) : await usersAPI.update(login.id, body);
      onSaved(data, isNew ? `Access given to ${person.name}.` : `Access of ${person.name} changed.`);
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
      setSaving(false);
    }
  };

  let title = `Access of ${person?.name}`;
  if (isNew) title = `Give access to ${person.name}`;
  else if (!employee) title = `Connect "${login.username}" to an employee`;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="access-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {isNew
              ? signed
                ? `A request goes to ${person.email}. The access starts when they accept it and choose a password.`
                : `The agreement letter goes to ${person.email} first. The access request follows by itself once it is signed.`
              : employee ? `Signs in with ${login.username}. Changes work the next time they open or reload the ERP.` : 'The password stays the same. After this they can also sign in with their email.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <FormSection title="Who" cols={employee ? 1 : 2}>
            {!employee && (
              <div>
                <Label htmlFor="access-employee">Employee</Label>
                <select id="access-employee" className={SELECT} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                  <option value="">Choose…</option>
                  {choices.map((row) => <option key={row.id} value={row.id}>{row.name} · {row.email}</option>)}
                </select>
              </div>
            )}
            <div>
              <Label htmlFor="access-role">Role</Label>
              <select id="access-role" className={SELECT} value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Choose…</option>
                {role && !roles.includes(role) && <option value={role}>{role}</option>}
                {roles.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
          </FormSection>
          <FormSection
            title="What they can open"
            hint="Dashboard, Printing Lab (their own work) and Acknowledgments are always there."
            action={(
              <span className="flex gap-1">
                <Button type="button" variant="ghost" size="sm" className="h-7" onClick={all}>Select all</Button>
                <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setModules([])}>Clear</Button>
              </span>
            )}
            cols={3}
          >
            {MODULES.map((mod) => (
              <label key={mod.key} className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-md border bg-white px-2.5 py-1.5 text-sm ${modules.includes(mod.key) ? 'border-orange-400 ring-1 ring-orange-200' : 'border-gray-300'}`}>
                <input type="checkbox" checked={modules.includes(mod.key)} onChange={() => toggle(mod.key)} />
                <span>{mod.label}</span>
              </label>
            ))}
          </FormSection>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={saving} data-testid="access-save">
              {saving ? 'Saving…' : isNew ? signed ? 'Send request by email' : 'Save and send the letter' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
