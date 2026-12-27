import React, { useMemo, useSyncExternalStore } from 'react';
import { ClipboardList, Download, LogOut } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { getUserDisplayName, useAuth } from '@/context/AuthContext';
import { useNavCounts } from '@/hooks/useNavCounts';
import { canPromptInstall, isInstalledApp, onInstallChange, promptInstall } from '@/utils/installApp';
import { visibleMenuGroups } from '../navItems';

/** One tile per screen: a group's own page first where it has one, and no screen twice. */
function tileGroups(canAccessModule) {
  const seen = new Set();
  return visibleMenuGroups(canAccessModule)
    .map((group) => ({
      id: group.id,
      label: group.label || 'General',
      items: group.items
        .flatMap((item) => (item.children ? [...(item.ownPage ? [item] : []), ...item.children] : [item]))
        // Home is always in the tabs below.
        .filter(({ path }) => path !== '/overview' && !seen.has(path) && seen.add(path)),
    }))
    .filter((group) => group.items.length);
}

/** Inside the window, so the counts are only loaded while the menu is open. */
function Tiles({ onClose, reload }) {
  const { canAccessModule } = useAuth();
  const { pathname } = useLocation();
  const { openOrderCount, ackCount, openCrmCount, labJobCount, labTaskCount } = useNavCounts();
  const counts = { '/orders': openOrderCount, '/acknowledgments': ackCount, '/crm': openCrmCount, '/lab/jobs': labJobCount, '/lab/tasks': labTaskCount };
  const groups = useMemo(() => tileGroups(canAccessModule), [canAccessModule]);

  return groups.map((group) => (
    <section key={group.id}>
      <h2 className="mb-1.5 text-xs font-semibold text-muted-foreground">{group.label}</h2>
      <div className="erp-phone-tiles">
        {group.items.map(({ icon: Icon, label, path }) => (
          <Link
            key={path}
            to={path}
            reloadDocument={reload}
            onClick={onClose}
            className="erp-phone-tile"
            aria-current={pathname === path ? 'page' : undefined}
          >
            <span>
              <Icon className="h-[22px] w-[22px]" />
              {counts[path] > 0 && <b>{counts[path] > 99 ? '99+' : counts[path]}</b>}
            </span>
            {/* A soft hyphen lets the longest name break in two on a narrow phone. */}
            {label.replace('Acknowledgments', 'Acknow\u00ADledgments')}
          </Link>
        ))}
      </div>
    </section>
  ));
}

export default function PhoneMenu({ open, onClose, reload, onTour }) {
  const { user, logout } = useAuth();
  const canPrompt = useSyncExternalStore(onInstallChange, canPromptInstall);
  const name = getUserDisplayName(user);

  const install = () => {
    onClose();
    if (canPrompt) void promptInstall();
    else toast.info('In your browser menu, tap “Add to Home screen” or “Install app”.', { duration: 8000 });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="erp-phone-menu" aria-describedby={undefined} data-testid="phone-menu">
        <DialogTitle className="sr-only">Menu</DialogTitle>
        <div className="flex items-center gap-3 pr-10">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink font-display text-base font-bold text-white">{name.charAt(0).toUpperCase()}</span>
          <div className="min-w-0">
            <p className="truncate font-display text-base font-bold text-ink">{name}</p>
            <p className="text-xs text-muted-foreground">{user?.role || 'Staff'}</p>
          </div>
        </div>
        <Tiles onClose={onClose} reload={reload} />
        <div className="erp-phone-rows">
          {!isInstalledApp() && (
            <button type="button" onClick={install} data-testid="phone-install"><Download />Install app on this phone</button>
          )}
          <button type="button" onClick={() => { onClose(); onTour(); }}><ClipboardList />Guided tour</button>
          <button type="button" className="text-red-700" onClick={() => { logout(); window.location.assign('/login'); }} data-testid="phone-logout"><LogOut />Log out</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
