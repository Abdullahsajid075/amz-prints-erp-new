import React, { useEffect, useState } from 'react';
import { DatabaseBackup, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { backupsAPI } from '@/services/api';
import { formatDateTime } from '@/utils/helpers';

const fileSize = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** The daily copy of the online database: how it is going, and its files. Administrators only. */
export default function BackupCard() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    backupsAPI.get().then((res) => setStatus(res.data))
      .catch((err) => setStatus({ problem: err?.response?.data?.message || 'The backups could not be checked.' }));
  }, []);

  const attempt = async (name, work, fallback) => {
    setBusy(name);
    try { await work(); } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || fallback);
    } finally { setBusy(''); }
  };
  const runNow = () => attempt('run', async () => {
    const res = await backupsAPI.run();
    setStatus(res.data);
    toast.success('Backup is ready.');
  }, 'The backup could not be made.');
  const download = (name) => attempt(name, () => backupsAPI.download(name), 'The file could not be downloaded.');

  const files = status?.files || [];
  const counts = status?.counts || {};
  const bad = status?.problem || status?.error || status?.warning || status?.late;
  return (
    <Card data-testid="backup-card">
      <CardHeader><CardTitle className="flex items-center gap-2"><DatabaseBackup className="h-5 w-5" />Daily backup</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {!status && <p className="text-sm text-muted-foreground">Checking the backups…</p>}
        {status?.enabled === false && <p className="text-sm text-muted-foreground">The daily backup runs on the online ERP only.</p>}
        {(status?.enabled || status?.problem) && (
          <div className={`rounded-md border px-3 py-2 text-sm ${bad ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-green-200 bg-green-50 text-green-900'}`}>
            {status.problem || (
              <>
                {status.at
                  ? <p>Last backup: <strong>{formatDateTime(status.at)}</strong>, with {counts.orders ?? 0} orders, {counts.customers ?? 0} customers, {counts.invoices ?? 0} invoices and {counts.payments ?? 0} payments.</p>
                  : <p>No backup has been made yet.</p>}
                {status.error && <p className="mt-1 break-words">The last try failed ({formatDateTime(status.failedAt)}): {status.error} It is tried again by itself.</p>}
                {status.warning && <p className="mt-1">{status.warning}</p>}
              </>
            )}
          </div>
        )}
        {status?.enabled && (
          <>
            <p className="text-sm text-muted-foreground">
              A full copy of the ERP is saved on the web server every day, separate from the database. The last 14 days are kept, and one file a month for 6 months.
              Download one now and then and keep it on your computer. It holds customer data, so do not share it.
            </p>
            <Button type="button" onClick={runNow} disabled={Boolean(busy)}>{busy === 'run' ? 'Making the backup…' : 'Back up now'}</Button>
          </>
        )}
        {files.length > 0 && (
          <ul className="divide-y rounded-md border">
            {files.map((file) => (
              <li key={file.name} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="min-w-0"><span className="font-medium">{formatDateTime(file.at)}</span> <span className="text-muted-foreground">{fileSize(file.size)}</span></span>
                <Button type="button" variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => download(file.name)} aria-label={`Download the backup of ${formatDateTime(file.at)}`}>
                  <Download className="mr-1 h-4 w-4" />{busy === file.name ? 'Downloading…' : 'Download'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
