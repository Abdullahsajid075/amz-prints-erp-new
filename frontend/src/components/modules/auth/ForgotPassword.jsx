import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SignInPage from '@/components/modules/auth/SignInPage';
import { authAPI } from '@/services/api';

/** Emails staff a link to choose a new password. It never says whether an address has a login. */
export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [problem, setProblem] = useState('');
  const [sending, setSending] = useState(false);

  const send = async (event) => {
    event.preventDefault();
    setProblem('');
    setSending(true);
    try {
      await authAPI.forgotPassword(email.trim());
      setSentTo(email.trim());
    } catch (err) {
      setProblem(err.response?.data?.message || 'The ERP could not be reached. Try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <SignInPage testId="forgot-password">
      {sentTo ? (
        <div className="space-y-4" role="status">
          <h1 className="erp-login-title">Check your email</h1>
          <p className="text-sm text-gray-700">If <b className="break-all">{sentTo}</b> has an ERP login, a link to choose a new password is on its way. It works for 60 minutes.</p>
          <p className="text-sm text-gray-700">Nothing after a few minutes? Look in the spam folder, or ask your admin whether your user is active.</p>
          <Button asChild variant="outline"><Link to="/login">Back to sign in</Link></Button>
        </div>
      ) : (
        <form onSubmit={send} className="space-y-5">
          <div>
            <h1 className="erp-login-title">Forgot password</h1>
            <p className="mt-1.5 text-sm text-gray-700">Write the email you sign in with. We send you a link to choose a new password.</p>
          </div>
          {problem && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{problem}</AlertDescription></Alert>}
          <div className="space-y-2">
            <Label htmlFor="forgot-email">Email</Label>
            <Input id="forgot-email" type="email" autoComplete="username" className="h-11 rounded-xl" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <p className="text-xs text-gray-600">Admin logins are not reset here. Another admin changes them in Settings, Users.</p>
          </div>
          <Button type="submit" className="h-11 w-full justify-between rounded-lg text-sm font-bold" disabled={sending} data-testid="forgot-send">
            {sending ? 'Sending…' : 'Email me the link'} <ArrowRight aria-hidden="true" />
          </Button>
          <Link to="/login" className="inline-block text-sm font-semibold text-[#a73206] underline">Back to sign in</Link>
        </form>
      )}
    </SignInPage>
  );
}
