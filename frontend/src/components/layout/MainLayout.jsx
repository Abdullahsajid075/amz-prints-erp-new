import React, { Component, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Navbar from './Navbar';
import Sidebar from './Sidebar';
import AppSurvey from './AppSurvey';
import LateTaskReminder from '@/components/modules/tasks/LateTaskReminder';
import AgentDock from '@/components/modules/assistant/AgentDock';
import PhoneTopBar from './phone/PhoneTopBar';
import PhoneTabBar from './phone/PhoneTabBar';
import { isPhoneFormPath, phoneTabs } from './navItems';
import { useIsPhone } from '@/hooks/useIsPhone';
import { useNewVersion } from '@/hooks/useNewVersion';
import ModuleGuard from '@/components/ModuleGuard';
import { isPosRoute } from '@/utils/posWindow';
import { useAuth } from '@/context/AuthContext';
import { moduleForPath } from '@/utils/permissions';

class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Page render failed', error, info);
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center" data-testid="page-error">
          <p className="font-semibold text-red-800 text-lg">This page could not be displayed.</p>
          <p className="text-sm text-red-600 mt-2">{String(this.state.error.message || this.state.error)}</p>
          <button
            type="button"
            className="mt-4 text-sm font-medium underline text-red-800"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const MainLayout = () => {
  const [mobileMenu, setMobileMenu] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  // The till opens without the sidebar, so products get the space.
  const [posSidebar, setPosSidebar] = useState(false);
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  const location = useLocation();
  const { user, canAccessModule, hasFullAccess } = useAuth();

  const isPos = isPosRoute(location.pathname);
  const phone = useIsPhone();
  const newVersion = useNewVersion();
  const [tourSignal, setTourSignal] = useState(0);
  const tabs = useMemo(() => phoneTabs(canAccessModule), [canAccessModule]);
  const isTab = ['/overview', ...tabs.map((tab) => tab.path)].includes(location.pathname);
  // Forms have their own save bar, and the till has its own header and cart bar.
  const showTabs = phone && !isPos && !isPhoneFormPath(location.pathname);

  const toggleSidebar = () => {
    if (desktop && isPos) setPosSidebar((open) => !open);
    else if (desktop) setDesktopCollapsed((collapsed) => !collapsed);
    else setMobileMenu((open) => !open);
  };
  const closeMobileMenu = () => setMobileMenu(false);

  useEffect(() => {
    const breakpoint = window.matchMedia('(min-width: 1024px)');
    const update = () => {
      setDesktop(breakpoint.matches);
      setMobileMenu(false);
    };
    breakpoint.addEventListener('change', update);
    return () => breakpoint.removeEventListener('change', update);
  }, []);

  useEffect(() => { setMobileMenu(false); }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenu) return undefined;
    const handleEscape = (event) => { if (event.key === 'Escape') setMobileMenu(false); };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [mobileMenu]);

  const sidebarOpen = desktop ? (isPos ? posSidebar : !desktopCollapsed) : mobileMenu;
  const originModule = useMemo(() => moduleForPath(location.pathname), [location.pathname]);

  return (
    <div className="erp-shell min-h-screen" data-docked={desktop && sidebarOpen} data-pos={isPos || undefined}>
      {!phone && (
        <>
          <Navbar toggleSidebar={toggleSidebar} sidebarOpen={sidebarOpen} />
          <Sidebar isOpen={sidebarOpen} closeSidebar={closeMobileMenu} />
        </>
      )}
      {phone && !isPos && <PhoneTopBar isTab={isTab} />}

      <main className="erp-workspace min-h-screen" data-testid="main-content">
        {isPos ? (
          <div className="erp-pos-workspace overflow-hidden">
            <ModuleGuard>
              <PageErrorBoundary resetKey={location.pathname}>
                <Outlet />
              </PageErrorBoundary>
            </ModuleGuard>
          </div>
        ) : (
          <div className="erp-content">
            <ModuleGuard>
              <PageErrorBoundary resetKey={location.pathname}>
                <Outlet />
              </PageErrorBoundary>
            </ModuleGuard>
          </div>
        )}
      </main>

      {hasFullAccess && <LateTaskReminder userId={user?.id} />}

      {/* Keep the guided tour out of the till's cart controls. */}
      {!isPos && (
        <AppSurvey
          user={user}
          canAccessModule={canAccessModule}
          originModule={originModule}
          startSignal={tourSignal}
        />
      )}
      {!isPos && !(phone && isPhoneFormPath(location.pathname)) && canAccessModule('assistant') && <AgentDock />}
      {showTabs && <PhoneTabBar tabs={tabs} reload={newVersion} onTour={() => setTourSignal((n) => n + 1)} />}
    </div>
  );
};

export default MainLayout;
