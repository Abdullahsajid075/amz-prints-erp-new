import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Edit, KeyRound, Link2, MailCheck, Plus, Power, PowerOff, RefreshCw, Send, Shield, Trash2, UserX, Users, UsersRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import CardMenu from '@/components/shared/CardMenu';
import AccessDialog from '@/components/modules/settings/AccessDialog';
import AdminLoginDialog from '@/components/modules/settings/AdminLoginDialog';
import { employeesAPI, usersAPI } from '@/services/api';
import { hasFullAccess, modulesText } from '@/utils/permissions';
import { ACCESS, accessLists } from '@/utils/staffAccess';

const BADGES = {
  [ACCESS.ON]: ['Access on', 'border-emerald-300 bg-emerald-50 text-emerald-800'],
  [ACCESS.WAITING]: ['Request sent', 'border-amber-300 bg-amber-50 text-amber-800'],
  [ACCESS.OFF]: ['Access off', 'border-gray-300 bg-gray-50 text-gray-700'],
};

const errorText = (err) => err.response?.data?.message || err.message || 'This did not work';

function StateBadge({ state }) {
  const [label, tone] = BADGES[state];
  return <Badge variant="outline" className={`shrink-0 ${tone}`}>{label}</Badge>;
}

function Row({ photo, name, line, children }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
        {photo
          ? <img src={photo} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" referrerPolicy="no-referrer" />
          : <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500"><UsersRound className="h-5 w-5" /></span>}
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{name}</p>
          <div className="break-words text-xs text-gray-600">{line}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </li>
  );
}

/** Settings, Users: employees and their access, old logins without an employee, and admins. */
export default function StaffAccess({ roles }) {
  const [users, setUsers] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const [access, setAccess] = useState(null);
  const [admin, setAdmin] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [userRes, employeeRes] = await Promise.all([usersAPI.getAll(), employeesAPI.getAll()]);
      setUsers(userRes.data);
      setEmployees(employeeRes.data);
      setProblem('');
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const { staff, unlinked, admins } = useMemo(() => accessLists(users, employees), [users, employees]);

  /** Says what happened to the email, which can fail although the access is saved. */
  const tell = (saved, message) => {
    if (saved.emailSent === false) {
      toast.error(`Saved, but the email did not go: ${saved.emailError} Use "Send request again".`);
    } else {
      toast.success(saved.emailSent ? `${message} Email sent to ${saved.email}.` : message);
    }
  };

  const run = async (login, action, message) => {
    setBusy(login.id);
    try {
      const { data } = await action();
      tell(data, message);
      await load();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy('');
    }
  };

  const sendLink = (login, message) => run(login, () => usersAPI.sendLink(login.id), message);
  const turn = (login, on) => run(login, () => usersAPI.update(login.id, { status: on ? 'Active' : 'Inactive' }), on ? 'Access is on.' : 'Access is off. They cannot sign in now.');
  const remove = (login) => {
    if (window.confirm(`Delete the login of ${login.name || login.username}? Their orders and tasks stay.`)) {
      run(login, () => usersAPI.delete(login.id), 'Login deleted.');
    }
  };

  const saved = (data, message) => {
    setAccess(null);
    setAdmin(null);
    tell(data, message);
    load();
  };

  return (
    <div className="space-y-4" data-testid="staff-access">
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5" />Employee access</CardTitle>
          <Button type="button" size="sm" variant="outline" onClick={load} disabled={loading}><RefreshCw className="mr-1 h-4 w-4" />Refresh</Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-gray-600">
            Only employees in HR with an email can get access. They receive a request by email, choose their own password, and see only what you tick.
          </p>
          {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
          {!loading && !problem && !staff.length && (
            <p className="text-sm text-gray-600">No employees yet. <Link className="font-semibold text-[#a73206] underline" to="/hr/employees">Add them in HR</Link>.</p>
          )}
          {loading && !staff.length && <p className="text-sm text-gray-600">Loading employees…</p>}
          {staff.length > 0 && (
            <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200">
              {staff.map(({ employee, login, state, hasEmail, isAdmin }) => (
                <Row
                  key={employee.id}
                  photo={employee.photo || employee.image}
                  name={employee.name}
                  line={(
                    <>
                      <p>{[employee.designation || employee.role, employee.department === 'Design' ? 'Designing' : employee.department].filter(Boolean).join(' · ')}</p>
                      <p>{employee.email || 'No email in HR'}</p>
                      {login && !isAdmin && <p>{login.role}: {modulesText(login)}</p>}
                    </>
                  )}
                >
                  {isAdmin && <Badge variant="outline">Admin</Badge>}
                  {!login && hasEmail && (
                    <Button type="button" size="sm" onClick={() => setAccess({ employee })} data-testid={`give-access-${employee.id}`}>
                      <KeyRound className="mr-1 h-4 w-4" />Give access
                    </Button>
                  )}
                  {!login && !hasEmail && (
                    <Button asChild size="sm" variant="outline"><Link to="/hr/employees">Add email in HR</Link></Button>
                  )}
                  {login && !isAdmin && (
                    <>
                      <StateBadge state={state} />
                      <Button type="button" size="sm" variant="outline" disabled={busy === login.id} onClick={() => setAccess({ employee, login })} data-testid={`change-access-${employee.id}`}>
                        <Edit className="mr-1 h-4 w-4" />Change
                      </Button>
                      <CardMenu
                        name={employee.name}
                        testId={`access-menu-${employee.id}`}
                        groups={[
                          {
                            items: [
                              state === ACCESS.WAITING && { label: 'Send request again', icon: Send, onSelect: () => sendLink(login, 'Request sent again.') },
                              state === ACCESS.ON && { label: 'Email a new password link', icon: MailCheck, onSelect: () => sendLink(login, 'Password link sent.') },
                              state === ACCESS.OFF
                                ? { label: 'Turn access on', icon: Power, onSelect: () => turn(login, true) }
                                : { label: 'Turn access off', icon: PowerOff, onSelect: () => turn(login, false) },
                            ],
                          },
                          { items: [{ label: 'Delete login', icon: Trash2, danger: true, onSelect: () => remove(login) }] },
                        ]}
                      />
                    </>
                  )}
                </Row>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {unlinked.length > 0 && (
        <Card className="border-amber-300" data-testid="unlinked-logins">
          <CardHeader><CardTitle className="flex items-center gap-2"><UserX className="h-5 w-5" />Logins without an employee ({unlinked.length})</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-gray-600">
              These older logins are not connected to an employee with an email. Those marked on still work. Connect each one to its employee, or turn it off.
            </p>
            <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200">
              {unlinked.map(({ login, state }) => (
                <Row key={login.id} name={login.name || login.username} line={<><p>Username: {login.username}</p><p>{login.role}: {modulesText(login)}</p></>}>
                  <StateBadge state={state} />
                  <Button type="button" size="sm" onClick={() => setAccess({ login })} data-testid={`connect-${login.id}`}><Link2 className="mr-1 h-4 w-4" />Connect</Button>
                  <CardMenu
                    name={login.name || login.username}
                    groups={[
                      { items: [state !== ACCESS.OFF && { label: 'Turn access off', icon: PowerOff, onSelect: () => turn(login, false) }] },
                      { items: [{ label: 'Delete login', icon: Trash2, danger: true, onSelect: () => remove(login) }] },
                    ]}
                  />
                </Row>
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
          <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200">
            {admins.map(({ login, state }) => (
              <Row key={login.id} name={login.name || login.username} line={<p>Username: {login.username} · {login.role}</p>}>
                <StateBadge state={state} />
                <Button type="button" size="sm" variant="outline" onClick={() => setAdmin(login)}><Edit className="mr-1 h-4 w-4" />Change</Button>
                <CardMenu
                  name={login.name || login.username}
                  groups={[{ items: [{ label: 'Delete login', icon: Trash2, danger: true, onSelect: () => remove(login) }] }]}
                />
              </Row>
            ))}
          </ul>
        </CardContent>
      </Card>

      {access && (
        <AccessDialog
          employee={access.employee}
          login={access.login}
          choices={staff.filter((row) => !row.login && row.hasEmail).map((row) => row.employee)}
          roles={roles.filter((role) => !hasFullAccess({ role }))}
          onClose={() => setAccess(null)}
          onSaved={saved}
        />
      )}
      {admin && <AdminLoginDialog login={admin.id ? admin : null} roles={roles.filter((role) => hasFullAccess({ role }))} onClose={() => setAdmin(null)} onSaved={saved} />}
    </div>
  );
}
