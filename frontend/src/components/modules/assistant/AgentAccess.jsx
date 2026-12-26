import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { usersAPI } from '@/services/api';
import { hasFullAccess, normalizePermissions } from '@/utils/permissions';

const nameOf = (user) => user.name || user.username;

/** Where an admin chooses which staff may use the assistant. */
export default function AgentAccess() {
  const [users, setUsers] = useState(null);
  const [saving, setSaving] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    usersAPI.getAll()
      .then(({ data }) => setUsers(data.filter((user) => !hasFullAccess(user) && String(user.status || 'Active').toLowerCase() === 'active')))
      .catch((err) => setProblem(err.response?.data?.message || err.message));
  }, []);

  const change = async (user, allowed) => {
    const others = normalizePermissions(user.permissions).filter((key) => key !== 'assistant');
    setSaving(user.id);
    try {
      const { data } = await usersAPI.update(user.id, { permissions: allowed ? [...others, 'assistant'] : others });
      setUsers((prev) => prev.map((row) => (row.id === user.id ? data : row)));
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
    } finally {
      setSaving('');
    }
  };

  return (
    <div className="erp-agent-scroll p-3" data-testid="assistant-access">
      <p className="mb-3 text-sm text-gray-600">Admins always have the AI Agent. Turn it on for others here. It only does what a person may already do in the ERP, and they see its button after they reload.</p>
      {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
      {!users && !problem && <Loader2 className="h-5 w-5 animate-spin text-gray-500" aria-label="Loading" />}
      {users?.length === 0 && <p className="text-sm text-gray-600">There are no staff logins yet. Add them in Settings.</p>}
      {users?.length > 0 && (
        <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
          {users.map((user) => (
            <li key={user.id}>
              <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0"><b className="block truncate font-medium text-gray-900">{nameOf(user)}</b><span className="text-xs text-gray-600">{user.role}</span></span>
                <Switch checked={normalizePermissions(user.permissions).includes('assistant')} disabled={!!saving} onCheckedChange={(allowed) => change(user, allowed)} aria-label={`AI Agent for ${nameOf(user)}`} />
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
