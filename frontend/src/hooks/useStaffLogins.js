import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { agreementsAPI, employeesAPI, usersAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { accessLists } from '@/utils/staffAccess';

const errorText = (err) => err.response?.data?.message || err.message || 'This did not work';

/** Employees, their logins and agreement letters, and the actions on them. Logins are for admins only. */
export function useStaffLogins(isAdmin) {
  const [data, setData] = useState({ users: [], employees: [], agreements: {} });
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    clearGasCache();
    try {
      const [users, employees, agreements] = await Promise.all([
        isAdmin ? usersAPI.getAll() : { data: [] }, employeesAPI.getAll(), agreementsAPI.getAll(),
      ]);
      setData({ users: users.data, employees: employees.data, agreements: agreements.data });
      setProblem('');
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);
  useEffect(() => { load(); }, [load]);

  /** Says what happened to the email, which can fail although the change is saved. */
  const tell = useCallback((saved, message) => {
    if (saved.emailSent === false) toast.error(`Saved, but the email did not go: ${saved.emailError} Send it again from the arrow menu.`);
    else if (saved.waitsForAgreement) toast.success(`${message} The agreement letter ${saved.emailSent ? 'was emailed' : 'is already sent'} to ${saved.email}. The access request goes by itself once it is signed.`);
    else toast.success(saved.emailSent ? `${message} Email sent to ${saved.email}.` : message);
  }, []);

  const run = async (key, action, message) => {
    setBusy(key);
    try {
      const { data: saved } = await action();
      tell(saved, message);
      await load();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy('');
    }
  };

  const lists = useMemo(() => accessLists(data.users, data.employees, data.agreements), [data]);
  return {
    ...lists, loading, problem, busy, load, tell, run,
    turn: (login, on) => run(login.id, () => usersAPI.update(login.id, { status: on ? 'Active' : 'Inactive' }), on ? 'User activated.' : 'User deactivated. They cannot sign in now.'),
    setWorking: (employee, on) => run(employee.id, () => employeesAPI.setActive(employee.id, on), on ? `${employee.name} is active again.` : `${employee.name} is inactive and cannot sign in now.`),
    remove: (login) => {
      if (window.confirm(`Delete the login of ${login.name || login.username}? Their orders and tasks stay.`)) {
        run(login.id, () => usersAPI.delete(login.id), 'Login deleted.');
      }
    },
  };
}
