import React, { useMemo } from 'react';
import { useAuth, getUserDisplayName } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PanelLeft, LogOut, Settings, LayoutGrid, ChevronDown } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import BrandLockup from '@/components/layout/BrandLockup';
import NotificationBell from '@/components/layout/NotificationBell';
import { useHomeLauncher } from '@/context/HomeLauncherContext';

const TITLE_MAP = [
  { match: '/overview', title: 'Overview' },
  { match: '/dashboard', title: 'App Launcher' },
  { match: '/quotations', title: 'Quotations' },
  { match: '/orders', title: 'Orders' },
  { match: '/tokens/counter', title: 'Token · Screen' },
  { match: '/tokens', title: 'Token · Booking' },
  { match: '/invoices', title: 'Invoices' },
  { match: '/customers', title: 'Customers' },
  { match: '/crm', title: 'CRM' },
  { match: '/acknowledgments', title: 'Acknowledgments' },
  { match: '/acknowledgements', title: 'Acknowledgments' },
  { match: '/tasks', title: 'Internal Tasks' },
  { match: '/broadcasts', title: 'Broadcasts' },
  { match: '/purchases', title: 'Purchases' },
  { match: '/warehouse/products', title: 'Products' },
  { match: '/warehouse/inventory/settings', title: 'Inventory settings' },
  { match: '/warehouse/inventory', title: 'Inventory' },
  { match: '/pos/settings', title: 'POS settings' },
  { match: '/warehouse', title: 'Warehouse' },
  { match: '/accounts/pos-statement', title: 'POS Statement' },
  { match: '/pos/counter', title: 'POS Counter' },
  { match: '/pos/statement', title: 'POS Statement' },
  { match: '/pos', title: 'POS' },
  { match: '/hr', title: 'HR' },
  { match: '/calculator', title: 'Cost Calculator' },
  { match: '/accounts/payments', title: 'Payments' },
  { match: '/accounts/expenses', title: 'Expenses' },
  { match: '/accounts/vendors', title: 'Vendors' },
  { match: '/accounts', title: 'Accounts' },
  { match: '/reports', title: 'Reports' },
  { match: '/settings', title: 'Settings' },
];

const Navbar = ({ toggleSidebar, sidebarOpen, isPos }) => {
  const { user, logout } = useAuth();
  const { company, primary } = useBrand();
  const navigate = useNavigate();
  const { openHome } = useHomeLauncher();
  const location = useLocation();
  const displayName = getUserDisplayName(user);
  const accent = primary || '#c84208';

  const pageTitle = useMemo(() => {
    const hit = TITLE_MAP.find((t) => location.pathname.startsWith(t.match));
    return hit?.title || company.name || 'AMZ Prints';
  }, [location.pathname, company.name]);

  const handleLogout = () => {
    logout();
    window.location.assign('/login');
  };

  const getInitials = (name) => {
    if (!name) return 'U';
    return name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);
  };

  return (
    <nav
      className="erp-topbar"
      data-testid="navbar"
      aria-label="Workspace toolbar"
    >
      <div className="erp-topbar-inner">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {!isPos && (
            <Button
              variant="ghost"
              size="icon"
              className="erp-toolbar-button"
              onClick={toggleSidebar}
              aria-label={sidebarOpen ? 'Hide navigation' : 'Show navigation'}
              aria-controls="erp-navigation"
              aria-expanded={sidebarOpen}
              data-testid="sidebar-toggle"
            >
              <PanelLeft className="h-5 w-5" />
            </Button>
          )}
          <div className="erp-topbar-brand min-w-0">
            <BrandLockup company={company} accent={accent} compact />
          </div>
          <p className="erp-toolbar-title truncate">{pageTitle}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="erp-toolbar-button"
            title="Apps home"
            aria-label="Open app launcher"
            onClick={openHome}
            data-testid="open-erp-home"
          >
            <LayoutGrid className="h-4 w-4" />
          </Button>
          <NotificationBell />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="erp-toolbar-profile"
                aria-label={`Account menu for ${displayName}`}
              >
                <Avatar className="h-8 w-8 shrink-0">
                  <AvatarFallback
                    className="font-display text-xs font-bold"
                    style={{ backgroundColor: '#211e1b', color: '#fff' }}
                  >
                    {getInitials(displayName)}
                  </AvatarFallback>
                </Avatar>
                <span className="hidden lg:flex flex-col items-start leading-tight min-w-0">
                  <span className="max-w-28 truncate text-xs font-semibold text-ink">{displayName}</span>
                  <span className="text-[10px] text-slate-500 font-medium">{user?.role || 'Staff'}</span>
                </span>
                <ChevronDown className="hidden lg:block h-3.5 w-3.5 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 rounded-xl">
              <DropdownMenuLabel>
                <div className="flex flex-col">
                  <span className="font-display">{displayName}</span>
                  <span className="text-xs text-slate-500 font-normal">{user?.role}</span>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <Settings className="mr-2 h-4 w-4" /> Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleLogout} className="text-red-600 focus:text-red-600">
                <LogOut className="mr-2 h-4 w-4" /> Logout
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
