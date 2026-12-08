import React from 'react';
import { NavLink } from 'react-router-dom';
import { Building2, ShoppingBag } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

export default function PurchaseSectionNav() {
  const { canAccessModule, canAccessVendors } = useAuth();
  if (!canAccessModule('purchases') || !canAccessModule('vendors') || !canAccessVendors) return null;

  const tabs = [
    { path: '/purchases', label: 'Purchase orders', icon: ShoppingBag },
    { path: '/purchases/vendors', label: 'Vendors', icon: Building2 },
  ];

  return (
    <nav className="flex flex-wrap gap-1 rounded-xl border border-border bg-white p-1.5 w-fit max-w-full" aria-label="Purchases">
      {tabs.map(({ path, label, icon: Icon }) => (
        <NavLink
          key={path}
          to={path}
          end
          className={({ isActive }) => cn(
            'inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
            isActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
