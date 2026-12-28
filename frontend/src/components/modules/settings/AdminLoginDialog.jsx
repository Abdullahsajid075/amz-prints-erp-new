import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { FormSection } from '@/components/ui/form-section';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { usersAPI } from '@/services/api';

const SELECT = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';

export default function AdminLoginDialog({ login, roles, onClose, onSaved }) {
  const [form, setForm] = useState({
    username: login?.username || '', name: login?.name || '', password: '',
    role: login?.role || roles[0] || 'Admin',
    status: login && String(login.status).toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
  });
  const [saving, setSaving] = useState(false);
  const set = (field) => (event) => setForm((now) => ({ ...now, [field]: event.target.value }));
  const choices = [...new Set([form.role, ...roles, 'Admin'])];

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = login ? await usersAPI.update(login.id, form) : await usersAPI.create(form);
      onSaved(data, login ? 'Admin login changed.' : 'Admin login added.');
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{login ? 'Change admin login' : 'Add an admin login'}</DialogTitle>
          <DialogDescription>An admin can open and change everything. For staff, use Employee access.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <FormSection title="Login" cols={2}>
            <div><Label htmlFor="admin-username">Username</Label><Input id="admin-username" value={form.username} onChange={set('username')} autoComplete="off" required /></div>
            <div><Label htmlFor="admin-name">Name</Label><Input id="admin-name" value={form.name} onChange={set('name')} /></div>
            <div>
              <Label htmlFor="admin-password">Password{login ? ' (blank = keep)' : ''}</Label>
              <Input id="admin-password" type="password" minLength={6} value={form.password} onChange={set('password')} autoComplete="new-password" required={!login} />
            </div>
            <div>
              <Label htmlFor="admin-role">Role</Label>
              <select id="admin-role" className={SELECT} value={form.role} onChange={set('role')}>
                {choices.map((role) => <option key={role} value={role}>{role}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="admin-status">Status</Label>
              <select id="admin-status" className={SELECT} value={form.status} onChange={set('status')}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </FormSection>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
