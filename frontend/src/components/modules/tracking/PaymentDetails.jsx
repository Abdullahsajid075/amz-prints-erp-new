import { useState } from 'react';
import { Button } from '@/components/ui/button';

const methods = [
  { name: 'UBL', title: 'Amazon Printing Services', number: '0409309806332', iban: 'PK40UNIL0109000309806332' },
  { name: 'Allied Bank', title: 'Amazon Printing Services', number: '04320010064936700021' },
  { name: 'Easy Paisa', title: 'Muhammad Abdullah Sajid', number: '03471136415', wallet: true },
  { name: 'U Paisa', title: 'Muhammad Abdullah Sajid', number: '03091583852', wallet: true },
];

export default function PaymentDetails() {
  const [feedback, setFeedback] = useState('');

  async function copy(value, label) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(label + ' copied.');
    } catch {
      setFeedback('Could not copy. Select and copy the number directly.');
    }
  }

  return (
    <main className="min-h-screen bg-stone-100 px-4 py-10 text-stone-950 sm:py-16">
      <div className="mx-auto max-w-3xl">
        <header className="rounded-2xl bg-stone-950 p-6 text-white sm:p-9">
          <p className="font-semibold text-orange-300">Amazon Printing Services</p>
          <h1 className="mt-2 text-3xl font-bold sm:text-4xl">Payment details</h1>
          <p className="mt-3 text-stone-200">Use one of the accounts below to make a manual transfer.</p>
        </header>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {methods.map((method) => (
            <section key={method.name} className="min-w-0 rounded-xl border border-stone-200 bg-white p-5">
              <h2 className="text-lg font-bold">{method.name}</h2>
              <p className="mt-1 text-sm text-stone-600">{method.title}</p>
              <dl className="mt-4 space-y-3">
                {[[method.wallet ? 'Wallet number' : 'Account number', method.number], ...(method.iban ? [['IBAN', method.iban]] : [])].map(([label, value]) => (
                  <div key={label} className="flex flex-wrap items-end justify-between gap-2">
                    <div className="min-w-0">
                      <dt className="text-xs text-stone-600">{label}</dt>
                      <dd className="break-all font-mono font-semibold">{value}</dd>
                    </div>
                    <Button variant="outline" size="sm" aria-label={`Copy ${method.name} ${label}`} onClick={() => copy(value, label)}>Copy</Button>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p role="status" className="mt-2 min-h-5 text-sm">{feedback}</p>
        <div className="mt-3 rounded-xl border border-orange-200 bg-orange-50 p-5">
          <p className="font-semibold">Please send your payment receipt after the transfer.</p>
          <p lang="ur" dir="rtl" className="mt-3 leading-loose">براہ مہربانی آن لائن ٹرانزیکشن کی سلپ پیمنٹ کرنے کے بعد لازمی سینڈ کریں۔ شکریہ</p>
        </div>
      </div>
    </main>
  );
}
