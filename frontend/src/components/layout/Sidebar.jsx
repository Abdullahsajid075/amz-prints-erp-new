import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { X, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAuth } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import BrandLockup from '@/components/layout/BrandLockup';
import { useNavCounts } from '@/hooks/useNavCounts';
import { visibleMenuGroups } from './navItems';

const pathMatches = (base, pathname) => {
  if (!base) return false;
  if (pathname === base) return true;
  return pathname.startsWith(`${base}/`);
};

const Sidebar = ({ isOpen, closeSidebar }) => {
  const { company, primary } = useBrand();
  const { canAccessModule } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [openGroup, setOpenGroup] = useState('');
  const { openOrderCount, ackCount, openCrmCount, labJobCount, labTaskCount } = useNavCounts();
  const labCounts = { '/lab/jobs': [labJobCount, 'jobs'], '/lab/tasks': [labTaskCount, 'tasks'] };
  const accent = primary || '#c84208';

  const visibleGroups = useMemo(() => visibleMenuGroups(canAccessModule), [canAccessModule]);

  const flatItems = useMemo(
    () => visibleGroups.flatMap((g) => g.items),
    [visibleGroups]
  );

  useEffect(() => {
    const active = flatItems.find(
      (item) => item.children?.length && (
        pathMatches(item.path, location.pathname)
        || item.children.some((c) => pathMatches(c.path, location.pathname))
      )
    );
    setOpenGroup(active ? active.path : '');
  }, [location.pathname, flatItems]);

  const toggleGroup = (path) => {
    setOpenGroup((prev) => (prev === path ? '' : path));
  };

  return (
    <>
      {isOpen && (
        <button
          type="button"
          className="erp-sidebar-backdrop"
          onClick={closeSidebar}
          aria-label="Close navigation"
          tabIndex={-1}
          data-testid="sidebar-backdrop"
        />
      )}
      <aside
        className="erp-sidebar"
        id="erp-navigation"
        data-open={isOpen}
        inert={!isOpen}
        data-testid="sidebar"
      >
        <div className="h-full flex flex-col min-h-0">
          <div className="erp-sidebar-brand">
            <BrandLockup company={company} accent={accent} compact invert />
            <Button
              variant="ghost"
              size="icon"
              className="erp-mobile-close text-white hover:text-white hover:bg-white/10 h-8 w-8"
              onClick={closeSidebar}
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <ScrollArea className="flex-1 min-h-0 px-3 py-3">
            <nav className="space-y-4" aria-label="ERP navigation">
              {visibleGroups.map((group) => (
                <div key={group.id}>
                  {group.label && (
                    <p className="erp-nav-caption">
                      {group.label}
                    </p>
                  )}
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const hasChildren = item.children && item.children.length > 0;
                      const expanded = hasChildren && openGroup === item.path;
                      const groupActive = hasChildren && (
                        pathMatches(item.path, location.pathname)
                        || item.children.some((c) => pathMatches(c.path, location.pathname))
                      );

                      if (!hasChildren) {
                        return (
                          <NavLink
                            key={item.path}
                            to={item.path}
                            end={item.path === '/overview'}
                            onClick={closeSidebar}
                            data-testid={item.testId}
                            className={({ isActive }) => cn(
                              'erp-nav-link',
                              isActive
                                ? 'text-white shadow-md'
                                : 'text-white/75 hover:text-white hover:bg-white/[0.12]'
                            )}
                          >
                            {({ isActive }) => (
                              <>
                                <item.icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-white' : 'text-white/75')} />
                                <span className="flex-1 truncate">{item.label}</span>
                                {item.path === '/acknowledgments' && ackCount > 0 && (
                                  <span
                                    className="ml-auto min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-bold leading-5 text-center tabular-nums"
                                    style={{
                                      backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : '#d97706',
                                      color: '#fff',
                                    }}
                                    title={`${ackCount} acknowledgments`}
                                    aria-label={`${ackCount} acknowledgments`}
                                  >
                                    {ackCount > 99 ? '99+' : ackCount}
                                  </span>
                                )}
                                {item.path === '/orders' && openOrderCount > 0 && (
                                  <span
                                    className="ml-auto min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-bold leading-5 text-center tabular-nums"
                                    style={{
                                      backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : '#c84208',
                                      color: '#fff',
                                    }}
                                    title={`${openOrderCount} open orders`}
                                    aria-label={`${openOrderCount} open orders`}
                                  >
                                    {openOrderCount > 99 ? '99+' : openOrderCount}
                                  </span>
                                )}
                                {labCounts[item.path]?.[0] > 0 && (
                                  <span
                                    className="ml-auto min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-bold leading-5 text-center tabular-nums"
                                    style={{
                                      backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : '#c84208',
                                      color: '#fff',
                                    }}
                                    aria-label={`${labCounts[item.path][0]} open ${labCounts[item.path][1]}`}
                                  >
                                    {labCounts[item.path][0] > 99 ? '99+' : labCounts[item.path][0]}
                                  </span>
                                )}
                                {item.path === '/crm' && openCrmCount > 0 && (
                                  <span
                                    className="ml-auto min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-bold leading-5 text-center tabular-nums"
                                    style={{
                                      backgroundColor: isActive ? 'rgba(255,255,255,0.22)' : '#c84208',
                                      color: '#fff',
                                    }}
                                    title={`${openCrmCount} open CRM queries`}
                                    aria-label={`${openCrmCount} open CRM queries`}
                                    data-testid="nav-crm-count"
                                  >
                                    {openCrmCount > 99 ? '99+' : openCrmCount}
                                  </span>
                                )}
                              </>
                            )}
                          </NavLink>
                        );
                      }

                      return (
                        <div key={item.path} className="space-y-0.5">
                          <button
                            type="button"
                            data-testid={item.testId}
                            onClick={() => {
                              toggleGroup(item.path);
                              if (item.path === '/pos') navigate(item.path);
                            }}
                            className={cn(
                              'erp-nav-link w-full text-left',
                              groupActive
                                ? 'text-white'
                                : 'text-white/75 hover:text-white hover:bg-white/[0.12]'
                            )}
                            data-current={groupActive || undefined}
                            aria-expanded={expanded}
                          >
                            <item.icon className={cn('h-4 w-4 shrink-0', groupActive ? 'text-white' : 'text-white/75')} />
                            <span className="flex-1">{item.label}</span>
                            <ChevronDown
                              className={cn(
                                'h-3.5 w-3.5 shrink-0 transition-transform duration-200',
                                expanded ? 'rotate-180' : '',
                                groupActive ? 'text-white/80' : 'text-white/60'
                              )}
                            />
                          </button>
                          {expanded && (
                            <div className="ml-3 pl-2.5 border-l border-white/10 space-y-0.5 py-0.5">
                              {item.children.map((child) => (
                                <NavLink
                                  key={`${child.path}-${child.label}`}
                                  to={child.path}
                                  end
                                  data-testid={child.testId}
                                  onClick={() => {
                                    closeSidebar();
                                  }}
                                  className={({ isActive }) => cn(
                                    'erp-nav-sub-link block text-[12.5px] py-1.5 px-2.5 rounded-md transition-colors',
                                    isActive
                                      ? 'font-semibold text-white'
                                      : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
                                  )}
                                >
                                  {child.label}
                                </NavLink>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </ScrollArea>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
