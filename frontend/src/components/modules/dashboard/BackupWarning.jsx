import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { backupsAPI } from '@/services/api';

/** Shown to administrators only when the daily backup has not worked for two days. */
export default function BackupWarning() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    let current = true;
    backupsAPI.get().then((res) => { if (current) setLate(Boolean(res.data?.late || res.data?.warning)); }, () => { /* not an administrator */ });
    return () => { current = false; };
  }, []);
  if (!late) return null;
  return (
    <Link to="/settings" role="alert" className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900" data-testid="backup-warning">
      <AlertTriangle className="h-5 w-5 shrink-0" />The daily backup needs attention. Open Settings, System.
    </Link>
  );
}
