import React from 'react';
import { UsersRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ACCESS } from '@/utils/staffAccess';

const TONES = {
  green: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  amber: 'border-amber-300 bg-amber-50 text-amber-800',
  gray: 'border-gray-300 bg-gray-50 text-gray-700',
};

export const StateBadge = ({ tone, children }) => <Badge variant="outline" className={`shrink-0 ${TONES[tone]}`}>{children}</Badge>;

const ACCESS_BADGES = { [ACCESS.ON]: ['green', 'User active'], [ACCESS.WAITING]: ['amber', 'Request sent, not accepted'], [ACCESS.OFF]: ['gray', 'User inactive'], [ACCESS.STOPPED]: ['amber', 'Stopped'] };

export function AccessBadge({ state }) {
  const [tone, label] = ACCESS_BADGES[state];
  return <StateBadge tone={tone}>{label}</StateBadge>;
}

/** One person or login in a list, with its buttons on the right, or below on a phone. */
export default function LoginRow({ photo, name, line, children }) {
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
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </li>
  );
}
