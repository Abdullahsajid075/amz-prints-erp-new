import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Printer } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import AgreementLetter from '@/components/modules/employees/AgreementLetter';
import SignaturePad from '@/components/modules/employees/SignaturePad';
import { agreementsAPI } from '@/services/api';
import { printAgreement } from '@/utils/employeeDocuments';

const errorText = (err) => err.response?.data?.message || 'The letter could not be reached. Try again.';

/** Opened from the email a new employee gets: read the agreement letter and sign it. */
export default function PublicAgreement() {
  // After the #, so the browser never sends it as part of the address.
  const [token] = useState(() => window.location.hash.slice(1));
  const [letter, setLetter] = useState(null);
  const [closed, setClosed] = useState('');
  const [signedName, setSignedName] = useState('');
  const [signature, setSignature] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    agreementsAPI.open(token).then(({ data }) => setLetter(data)).catch((err) => setClosed(errorText(err)));
  }, [token]);

  const sign = async (event) => {
    event.preventDefault();
    if (!accepted) { setProblem('Tick that you have read and accept the letter.'); return; }
    if (!signature) { setProblem('Draw your signature in the box.'); return; }
    setProblem('');
    setSaving(true);
    try {
      const { data } = await agreementsAPI.sign({ token, mark: letter.mark, accepted, signedName, signature });
      setLetter({ ...data, company: letter.company, justSigned: true });
      window.scrollTo(0, 0);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const { company } = letter || {};
  return (
    <main className="min-h-screen bg-[#f6f3f0] px-3 py-5 sm:py-10" data-testid="agreement-page">
      <div className="mx-auto max-w-2xl rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-10">
        {!letter && !closed && <Loader2 className="h-6 w-6 animate-spin text-gray-600" aria-label="Loading" />}
        {closed && (
          <>
            <h1 className="text-xl font-bold text-ink">Link not available</h1>
            <p role="alert" className="mt-2 text-sm text-gray-700">{closed}</p>
          </>
        )}
        {letter && (
          <>
            {letter.signed && (
              <div className="mb-6 flex gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900" role="status">
                <CheckCircle2 className="h-6 w-6 shrink-0" />
                <div className="min-w-0 text-sm">
                  <p className="text-base font-bold">{letter.justSigned ? 'Thank you, your letter is signed.' : 'This letter is signed.'}</p>
                  {letter.justSigned && (
                    <p>{letter.accessEmailSent ? `Step 2: your ERP access is in a new email to ${letter.email}.` : 'Step 2: the office now sets up your ERP access. You will get an email.'}</p>
                  )}
                </div>
              </div>
            )}
            <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#c84208] pb-4">
              {company.logo ? <img src={company.logo} alt={company.name} className="h-14 max-w-[180px] object-contain" /> : <p className="text-xl font-extrabold text-[#c84208]">{company.name}</p>}
              <address className="text-xs not-italic leading-relaxed text-gray-700 sm:text-right">
                {[company.logo && company.name, company.address, company.phone, company.email].filter(Boolean).map((line) => <div key={line}>{line}</div>)}
              </address>
            </header>
            <h1 className="mb-4 text-2xl font-bold text-ink">Agreement letter</h1>
            <AgreementLetter text={letter.text} />
            {letter.signed ? (
              <div className="mt-8 border-t border-gray-200 pt-4 text-sm text-gray-800">
                <img src={letter.signature} alt={`Signature of ${letter.signedName}`} className="h-20 max-w-full object-contain" />
                <p className="font-bold">{letter.signedName}</p>
                <p>Signed online on {new Date(letter.signedAt).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}</p>
                <Button type="button" variant="outline" className="mt-4" onClick={() => printAgreement(letter, company)}><Printer className="mr-2 h-4 w-4" />Print or save as PDF</Button>
              </div>
            ) : (
              <form onSubmit={sign} className="mt-8 space-y-5 border-t border-gray-200 pt-6">
                <div className="space-y-2">
                  <Label htmlFor="signed-name">Your full name</Label>
                  <Input id="signed-name" className="h-11" value={signedName} onChange={(e) => setSignedName(e.target.value)} placeholder={letter.name} autoComplete="name" minLength={3} required />
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium">Your signature, with a finger or the mouse</p>
                  <SignaturePad onChange={(image) => { setSignature(image); setProblem(''); }} />
                </div>
                <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-900">
                  <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
                  <span>I have read this letter and I accept it.</span>
                </label>
                {problem && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{problem}</AlertDescription></Alert>}
                <Button type="submit" className="h-12 w-full text-base font-bold" disabled={saving} data-testid="agreement-sign">{saving ? 'Saving…' : 'Sign the letter'}</Button>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
