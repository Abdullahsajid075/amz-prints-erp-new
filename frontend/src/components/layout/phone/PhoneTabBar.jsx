import React, { useState } from 'react';
import { Home, LayoutGrid, Plus } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useLiveOrderData } from '@/context/LiveOrdersContext';
import { useLabCounts } from '@/hooks/useLab';
import { isOpenOrder } from '@/utils/constants';
import PhoneMenu from './PhoneMenu';
import PhoneCreate from './PhoneCreate';

function Tab({ item, current, reload, badge }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.path}
      reloadDocument={reload}
      className="erp-phone-tab"
      aria-current={current ? 'page' : undefined}
      data-testid={`phone-tab-${item.path.slice(1)}`}
    >
      <span className="erp-phone-tab-icon">
        <Icon className="h-[22px] w-[22px]" />
        {badge > 0 && <b aria-label={`${badge} open`}>{badge > 99 ? '99+' : badge}</b>}
      </span>
      {item.label}
    </Link>
  );
}

/** Bottom tabs of the phone layout. `reload` loads the page fresh, to move to a new release. */
export default function PhoneTabBar({ tabs, reload, onTour }) {
  const { pathname } = useLocation();
  const { orders } = useLiveOrderData();
  const lab = useLabCounts();
  const badges = { '/orders': orders.filter(isOpenOrder).length, '/lab/jobs': lab.jobs, '/lab/tasks': lab.tasks };
  const [sheet, setSheet] = useState(null);
  const close = () => setSheet(null);
  const isCurrent = (path) => pathname === path || pathname.startsWith(`${path}/`);
  const onTab = [{ path: '/overview' }, ...tabs].some((tab) => isCurrent(tab.path));

  return (
    <>
      <nav className="erp-phone-tabs" aria-label="Main" data-testid="phone-tab-bar">
        <Tab item={{ icon: Home, label: 'Home', path: '/overview' }} current={isCurrent('/overview')} reload={reload} />
        {tabs[0] && <Tab item={tabs[0]} current={isCurrent(tabs[0].path)} reload={reload} badge={badges[tabs[0].path]} />}
        <button type="button" className="erp-phone-tab" onClick={() => setSheet('create')} aria-haspopup="dialog" data-testid="phone-create">
          <span className="erp-phone-plus"><Plus className="h-6 w-6" strokeWidth={2.5} /></span>
          <span className="sr-only">Create</span>
        </button>
        {tabs[1] && <Tab item={tabs[1]} current={isCurrent(tabs[1].path)} reload={reload} badge={badges[tabs[1].path]} />}
        <button type="button" className="erp-phone-tab" onClick={() => setSheet('menu')} aria-haspopup="dialog" data-current={!onTab || undefined} data-testid="phone-menu-button">
          <span className="erp-phone-tab-icon"><LayoutGrid className="h-[22px] w-[22px]" /></span>
          Menu
        </button>
      </nav>
      <PhoneCreate open={sheet === 'create'} onClose={close} />
      <PhoneMenu open={sheet === 'menu'} onClose={close} reload={reload} onTour={onTour} />
    </>
  );
}
