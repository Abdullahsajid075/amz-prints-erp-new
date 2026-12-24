import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useBrand } from '@/context/BrandContext';
import NotificationBell from '@/components/layout/NotificationBell';
import { parentPath, phoneTitleForPath } from '../navItems';

/** Title bar of the phone layout: back arrow or logo, screen name, notifications. */
export default function PhoneTopBar({ isTab }) {
  const { company } = useBrand();
  const { pathname } = useLocation();
  const home = pathname === '/overview';

  return (
    <header className="erp-phone-bar" data-testid="phone-top-bar">
      {isTab ? (
        <img src={company.logo || '/amz-erp-icon.png'} alt="" className="ml-1.5 h-8 w-8 shrink-0 rounded-lg object-contain" />
      ) : (
        <Link to={parentPath(pathname)} className="erp-phone-icon" aria-label="Back" data-testid="phone-back">
          <ArrowLeft className="h-[22px] w-[22px]" />
        </Link>
      )}
      <h1 className="min-w-0 flex-1 truncate font-display text-[19px] font-bold text-ink">
        {home ? (company.name || 'AMZ Prints') : phoneTitleForPath(pathname)}
      </h1>
      <NotificationBell />
    </header>
  );
}
