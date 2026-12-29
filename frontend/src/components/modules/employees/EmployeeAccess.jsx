import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Edit, FileSignature, FileText, KeyRound, MailCheck, Power, PowerOff, RefreshCw, Send, Trash2, UserCheck, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import AccessDialog from '@/components/modules/employees/AccessDialog';
import LetterTextDialog from '@/components/modules/employees/LetterTextDialog';
import LoginRow, { AccessBadge, StateBadge } from '@/components/modules/employees/LoginRow';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { useStaffLogins } from '@/hooks/useStaffLogins';
import { agreementsAPI, usersAPI } from '@/services/api';
import { printAgreement } from '@/utils/employeeDocuments';
import { modulesText } from '@/utils/permissions';
import { ACCESS, hasLeft } from '@/utils/staffAccess';

const day = (value) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function AgreementBadge({ agreement }) {
  if (agreement.signedAt) return <StateBadge tone="green">1. Signed {day(agreement.signedAt)}</StateBadge>;
  if (agreement.sentAt) return <StateBadge tone="amber">1. Letter sent, not signed</StateBadge>;
  return <StateBadge tone="gray">1. Letter not sent</StateBadge>;
}

/** HR, ERP access: each employee's two steps, the agreement letter and then the login. */
export default function EmployeeAccess() {
  const { hasFullAccess: isAdmin } = useAuth();
  const { company } = useBrand();
  const { staff, loading, problem, busy, load, tell, run, turn, setWorking, remove } = useStaffLogins(isAdmin);
  const [access, setAccess] = useState(null);
  const [letterOpen, setLetterOpen] = useState(false);

  const sendLetter = (employee) => run(employee.id, () => agreementsAPI.send(employee.id), 'Agreement letter sent.');
  const showLetter = async (employee) => {
    try {
      const { data } = await agreementsAPI.signed(employee.id);
      if (!printAgreement(data, company || {}).ok) toast.error('The browser blocked the window. Allow popups for the ERP.');
    } catch (err) {
      toast.error(err.response?.data?.message || err.message);
    }
  };

  return (
    <div className="space-y-4" data-testid="employee-access">
      <div className="erp-page-banner flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">HR · ERP access</h1>
          <p className="mt-0.5 text-sm">Step 1: the employee signs the agreement letter. Step 2: they get their access by email.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin && <Button type="button" variant="outline" onClick={() => setLetterOpen(true)} data-testid="edit-letter"><FileText className="mr-1.5 h-4 w-4" />Agreement text</Button>}
          <Button type="button" variant="outline" onClick={load} disabled={loading}><RefreshCw className="mr-1.5 h-4 w-4" />Refresh</Button>
        </div>
      </div>

      <p className="text-sm text-gray-700">
        A new employee with an email gets the letter as soon as they are added in HR. {isAdmin
          ? 'You can choose their access before or after they sign; it only starts after the letter is signed.'
          : 'An admin chooses what they can open in the ERP.'}
      </p>
      {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
      {loading && !staff.length && <p className="text-sm text-gray-600">Loading employees…</p>}
      {!loading && !problem && !staff.length && (
        <p className="text-sm text-gray-600">No employees yet. <Link className="font-semibold text-[#a73206] underline" to="/hr/employees">Add them first</Link>.</p>
      )}
      {staff.length > 0 && (
        <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
          {staff.map(({ employee, login, state, hasEmail, isAdmin: ofAdmin, agreement }) => {
            const signed = !!agreement.signedAt;
            const left = hasLeft(employee);
            return (
              <LoginRow
                key={employee.id}
                photo={employee.photo || employee.image}
                name={employee.name}
                line={(
                  <>
                    <p>{[employee.designation || employee.role, employee.department === 'Design' ? 'Designing' : employee.department].filter(Boolean).join(' · ')}</p>
                    <p>{employee.email || 'No email yet'}</p>
                    {login && !ofAdmin && <p>{login.role}: {modulesText(login)}</p>}
                  </>
                )}
              >
                {left && <StateBadge tone="gray">Employee inactive</StateBadge>}
                {left && !ofAdmin && isAdmin && <Button type="button" size="sm" disabled={busy === employee.id} onClick={() => setWorking(employee, true)} data-testid={`activate-${employee.id}`}><UserCheck className="mr-1 h-4 w-4" />Activate employee</Button>}
                {ofAdmin && <StateBadge tone="gray">Admin</StateBadge>}
                {!hasEmail && !ofAdmin && <Button asChild size="sm" variant="outline"><Link to="/hr/employees">Add the email</Link></Button>}
                {!ofAdmin && (hasEmail || login) && (
                  <>
                    <AgreementBadge agreement={agreement} />
                    {login && (state === ACCESS.WAITING && !signed
                      ? <StateBadge tone="amber">2. Starts after signing</StateBadge>
                      : <AccessBadge state={state} />)}
                    {!login && !signed && !agreement.sentAt && (
                      <Button type="button" size="sm" variant="outline" disabled={busy === employee.id} onClick={() => sendLetter(employee)} data-testid={`send-letter-${employee.id}`}>
                        <FileSignature className="mr-1 h-4 w-4" />Send letter
                      </Button>
                    )}
                    {isAdmin && !login && (
                      <Button type="button" size="sm" onClick={() => setAccess({ employee, signed })} data-testid={`give-access-${employee.id}`}><KeyRound className="mr-1 h-4 w-4" />Give access</Button>
                    )}
                    {isAdmin && login && !left && (
                      <Button type="button" size="sm" variant="outline" disabled={busy === login.id} onClick={() => setAccess({ employee, login, signed })} data-testid={`change-access-${employee.id}`}><Edit className="mr-1 h-4 w-4" />Change</Button>
                    )}
                    <CardMenu
                      name={employee.name}
                      testId={`access-menu-${employee.id}`}
                      groups={[
                        {
                          items: [
                            signed && { label: 'Signed letter', icon: FileSignature, onSelect: () => showLetter(employee) },
                            !signed && hasEmail && !left && { label: agreement.sentAt ? 'Send letter again' : 'Send agreement letter', icon: Send, onSelect: () => sendLetter(employee) },
                            isAdmin && signed && !left && state === ACCESS.WAITING && { label: 'Send access request again', icon: Send, onSelect: () => run(login.id, () => usersAPI.sendLink(login.id), 'Request sent again.') },
                            isAdmin && state === ACCESS.ON && { label: 'Email a new password link', icon: MailCheck, onSelect: () => run(login.id, () => usersAPI.sendLink(login.id), 'Password link sent.') },
                            isAdmin && login && (state === ACCESS.OFF
                              ? !left && { label: 'Activate user', icon: Power, onSelect: () => turn(login, true) }
                              : { label: 'Deactivate user', hint: 'Login only', icon: PowerOff, onSelect: () => turn(login, false) }),
                            isAdmin && !left && { label: 'Deactivate employee', hint: 'Login too', icon: UserX, onSelect: () => setWorking(employee, false) },
                          ],
                        },
                        { items: [isAdmin && login && { label: 'Delete login', icon: Trash2, danger: true, onSelect: () => remove(login) }] },
                      ]}
                    />
                  </>
                )}
              </LoginRow>
            );
          })}
        </ul>
      )}

      {access && (
        <AccessDialog
          {...access}
          onClose={() => setAccess(null)}
          onSaved={(saved, message) => { setAccess(null); tell(saved, message); load(); }}
        />
      )}
      {letterOpen && <LetterTextDialog onClose={() => setLetterOpen(false)} />}
    </div>
  );
}
