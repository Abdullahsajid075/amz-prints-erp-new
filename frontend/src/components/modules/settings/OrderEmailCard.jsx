import React, { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { notificationsAPI } from '@/services/api';
import { DEFAULT_EMAIL_STAGES, EMAIL_STAGE_OPTIONS } from '@/utils/orderEmail';

const emailTime = (at) => new Date(at).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Which order stages email the customer, and whether the server can send. */
export default function OrderEmailCard({ notifications, onChange }) {
  const [status, setStatus] = useState(null);
  const [testing, setTesting] = useState(false);
  const enabled = notifications.emailOrderStatus !== false;
  const chosen = Array.isArray(notifications.emailStages) ? notifications.emailStages : DEFAULT_EMAIL_STAGES;

  const loadStatus = () => notificationsAPI.getEmailStatus()
    .then((res) => setStatus(res.data || {}))
    .catch(() => setStatus({ failed: true }));

  useEffect(() => { loadStatus(); }, []);

  const toggleStage = (stage, on) => onChange(
    'emailStages',
    EMAIL_STAGE_OPTIONS.filter((option) => (option === stage ? on : chosen.includes(option))),
  );

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await notificationsAPI.test({ channel: 'email' });
      toast.success(`Test email sent to ${res.data?.to}. Check its inbox.`);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'The test email could not be sent.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Mail className="h-5 w-5" />Order emails to customers</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {status?.configured && (
          <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">
            Emails are sent from <strong className="break-all">{status.from}</strong>.
          </p>
        )}
        {status && !status.configured && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {status.failed
              ? 'Could not check whether email is set up.'
              : 'Email is not set up yet. Add SMTP_USER and SMTP_PASSWORD to api.amzprints.com in Hostinger. Until then no emails are sent.'}
          </p>
        )}
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="order-emails" className="text-sm">Email the customer when their order reaches a stage</Label>
          <Switch id="order-emails" checked={enabled} onCheckedChange={(on) => onChange('emailOrderStatus', on)} />
        </div>
        <fieldset disabled={!enabled} className={enabled ? '' : 'opacity-50'}>
          <legend className="mb-2 text-sm font-medium">Stages that send an email</legend>
          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
            {EMAIL_STAGE_OPTIONS.map((stage) => (
              <label key={stage} className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm">
                <Checkbox
                  checked={chosen.includes(stage)}
                  disabled={!enabled}
                  onCheckedChange={(on) => toggleStage(stage, on === true)}
                />
                {stage}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-xs text-gray-500">
          The email goes one minute after the change, so a mistake put right within that minute is not emailed.
          Customers without an email address, and POS sales, are skipped.
        </p>
        <Button type="button" variant="outline" disabled={testing || !status?.configured} onClick={sendTest}>
          <Mail className="mr-2 h-4 w-4" />{testing ? 'Sending…' : 'Send test email'}
        </Button>
        {status?.recent?.length > 0 && (
          <div>
            <h4 className="mb-1 text-sm font-medium">Latest emails</h4>
            <ul className="max-h-64 divide-y overflow-y-auto rounded-md border text-sm">
              {status.recent.map((item, index) => (
                <li key={`${item.at}-${index}`} className="px-3 py-2">
                  <div className="flex flex-wrap justify-between gap-x-3">
                    <span className="font-medium">{item.order} · {item.stage}</span>
                    <span className={item.ok ? 'text-green-700' : 'text-red-700'}>{item.ok ? 'Sent' : 'Not sent'}</span>
                  </div>
                  <div className="break-words text-xs text-gray-500">{item.to} · {emailTime(item.at)}</div>
                  {!item.ok && <div className="text-xs text-red-700">{item.error}{item.again ? ' It will be tried again.' : ''}</div>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
