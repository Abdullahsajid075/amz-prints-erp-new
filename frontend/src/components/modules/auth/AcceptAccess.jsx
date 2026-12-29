import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, Loader2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SignInPage from '@/components/modules/auth/SignInPage';
import { authAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { tokenStorage } from '@/services/tokenStorage';

const errorText = (err) => err.response?.data?.message || 'The ERP could not be reached. Try again.';

/** Opened from the email an employee gets: accept the access, or choose a new password. */
export default function AcceptAccess() {
  // After the #, so the browser never sends it as part of the address.
  const [token] = useState(() => window.location.hash.slice(1));
  const [person, setPerson] = useState(null);
  const [closed, setClosed] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    authAPI.readStaffLink(token).then(({ data }) => setPerson(data)).catch((err) => setClosed(errorText(err)));
  }, [token]);

  const accept = async (event) => {
    event.preventDefault();
    if (password.trim().length < 6) { setProblem('The password must have at least 6 characters.'); return; }
    if (password !== again) { setProblem('The two passwords are not the same.'); return; }
    setProblem('');
    setSaving(true);
    try {
      const { data } = await authAPI.acceptStaffLink(token, password);
      tokenStorage.setToken(data.token);
      tokenStorage.setUser(data.user);
      clearGasCache();
      window.location.replace('/overview');
    } catch (err) {
      setProblem(errorText(err));
      setSaving(false);
    }
  };

  return (
    <SignInPage testId="accept-access">
      {!person && !closed && <Loader2 className="h-6 w-6 animate-spin text-gray-600" aria-label="Loading" />}
      {closed && (
        <div className="space-y-4">
          <h1 className="erp-login-title">Link not available</h1>
          <p className="text-sm text-gray-700" role="alert">{closed}</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild><Link to="/forgot">Forgot password</Link></Button>
            <Button asChild variant="outline"><Link to="/login">Go to sign in</Link></Button>
          </div>
        </div>
      )}
      {person && (
        <form onSubmit={accept} className="space-y-5">
          <div>
            <h1 className="erp-login-title">{person.isNew ? `Welcome, ${person.name}` : 'Choose a new password'}</h1>
            <p className="mt-1.5 text-sm text-gray-700">
              {person.isNew ? 'You have been given access to the ERP. Choose a password to accept it.' : `For ${person.name}.`} You sign in with <b className="break-all">{person.email}</b>.
            </p>
          </div>
          {problem && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{problem}</AlertDescription></Alert>}
          <input type="text" name="username" autoComplete="username" value={person.email} readOnly hidden />
          <div className="space-y-2">
            <Label htmlFor="new-password">New password</Label>
            <Input id="new-password" type="password" autoComplete="new-password" className="h-11 rounded-xl" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <p className="text-xs text-gray-600">At least 6 characters. Only you know it; your admin cannot see it.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="repeat-password">Same password again</Label>
            <Input id="repeat-password" type="password" autoComplete="new-password" className="h-11 rounded-xl" value={again} onChange={(e) => setAgain(e.target.value)} required />
          </div>
          <Button type="submit" className="h-11 w-full justify-between rounded-lg text-sm font-bold" disabled={saving} data-testid="accept-save">
            {saving ? 'Saving…' : person.isNew ? 'Accept and open the ERP' : 'Save and open the ERP'} <ArrowRight aria-hidden="true" />
          </Button>
        </form>
      )}
    </SignInPage>
  );
}
