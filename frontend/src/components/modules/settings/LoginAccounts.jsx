import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Edit, KeyRound, Link2, Plus, PowerOff, Shield, Trash2, UserX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import CardMenu from '@/components/shared/CardMenu';
import AccessDialog from '@/components/modules/employees/AccessDialog';
import LoginRow, { AccessBadge } from '@/components/modules/employees/LoginRow';
import AdminLoginDialog from '@/components/modules/settings/AdminLoginDialog';
import { useStaffLogins } from '@/hooks/useStaffLogins';
import { hasFullAccess, modulesText } from '@/utils/permissions';
import { ACCESS } from '@/utils/staffAccess';

const LIST = 'divide-y divide-gray-200 rounded-lg border border-gray-200';

/** Settings, Users: admin logins, and older logins that no employee has. Employees are in HR. */
export default function LoginAccounts({ roles }) {
  const { staff, unlinked, admins, problem, load, tell, turn, remove } = useStaffLogins(true);
  const [access, setAccess] = useState(null);
  const [admin, setAdmin] = useState(null);
  const saved = (data, message) => {
    setAccess(null);
    setAdmin(null);
    tell(data, message);
    load();
  };

  return (
    <div className="space-y-4" data-testid="login-accounts">
      {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="min-w-0 flex-1 basis-64 text-sm text-gray-700">Employees get their access in HR: they sign the agreement letter first, then receive their login by email.</p>
          <Button asChild><Link to="/hr/access"><KeyRound className="mr-1.5 h-4 w-4" />Open ERP access in HR</Link></Button>
        </CardContent>
      </Card>

      {unlinked.length > 0 && (
        <Card className="border-amber-300" data-testid="unlinked-logins">
          <CardHeader><CardTitle className="flex items-center gap-2"><UserX className="h-5 w-5" />Logins without an employee ({unlinked.length})</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-gray-600">These older logins are stopped, because they are not connected to an employee in HR. Connect one to its employee, who needs an email in HR, and it works again with the same password.</p>
            <ul className={LIST}>
              {unlinked.map(({ login, state }) => (
                <LoginRow key={login.id} name={login.name || login.username} line={<><p>Username: {login.username}</p><p>{login.role}: {modulesText(login)}</p></>}>
                  <AccessBadge state={state} />
                  <Button type="button" size="sm" onClick={() => setAccess({ login })} data-testid={`connect-${login.id}`}><Link2 className="mr-1 h-4 w-4" />Connect</Button>
                  <CardMenu
                    name={login.name || login.username}
                    groups={[
                      { items: [state !== ACCESS.OFF && { label: 'Deactivate user', icon: PowerOff, onSelect: () => turn(login, false) }] },
                      { items: [{ label: 'Delete login', icon: Trash2, danger: true, onSelect: () => remove(login) }] },
                    ]}
                  />
                </LoginRow>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2"><Shield className="h-5 w-5" />Admin logins</CardTitle>
          <Button type="button" size="sm" variant="outline" onClick={() => setAdmin({})} data-testid="add-admin"><Plus className="mr-1 h-4 w-4" />Add admin</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-gray-600">Admins sign in with a username and password and can open everything.</p>
          <ul className={LIST}>
            {admins.map(({ login, state }) => (
              <LoginRow key={login.id} name={login.name || login.username} line={<p>Username: {login.username} · {login.role}</p>}>
                <AccessBadge state={state} />
                <Button type="button" size="sm" variant="outline" onClick={() => setAdmin(login)}><Edit className="mr-1 h-4 w-4" />Change</Button>
                <CardMenu
                  name={login.name || login.username}
                  groups={[{ items: [{ label: 'Delete login', icon: Trash2, danger: true, onSelect: () => remove(login) }] }]}
                />
              </LoginRow>
            ))}
          </ul>
        </CardContent>
      </Card>

      {access && (
        <AccessDialog
          login={access.login}
          choices={staff.filter((row) => !row.login && row.hasEmail).map((row) => row.employee)}
          onClose={() => setAccess(null)}
          onSaved={saved}
        />
      )}
      {admin && <AdminLoginDialog login={admin.id ? admin : null} roles={roles.filter((role) => hasFullAccess({ role }))} onClose={() => setAdmin(null)} onSaved={saved} />}
    </div>
  );
}
