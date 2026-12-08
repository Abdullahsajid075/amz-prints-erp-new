import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DndContext, PointerSensor, KeyboardSensor, useSensor, useSensors, closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext, useSortable, rectSortingStrategy, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowRight, ArrowUpRight, ClipboardList, GripVertical, LayoutDashboard, MessageSquare, Plus, RotateCcw, Search, ShoppingCart, X } from 'lucide-react';
import { useAuth, getUserDisplayName } from '@/context/AuthContext';
import { ERP_HOME_APPS, ERP_HOME_CATEGORIES } from '@/utils/erpApps';
import { productsAPI, purchasesAPI, customersAPI } from '@/services/api';
import { isOpenOrder } from '@/utils/constants';
import { buildPurchaseNeeds, buildLowQuantityAlerts } from '@/utils/purchaseNeeds';
import { countOpenCrmQueries } from '@/utils/crmStages';
import { useDashboardLayout } from '@/hooks/useDashboardLayout';
import { useLiveOrderData } from '@/context/LiveOrdersContext';

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function SortableApp({ app, count, onOpen, canReorder }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: app.id,
    disabled: !canReorder,
  });
  const Icon = app.icon;
  return (
    <div
      ref={setNodeRef}
      className="erp-home-tile"
      data-dragging={isDragging}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button type="button" className="erp-home-app" onClick={() => onOpen(app)} data-testid={`erp-home-app-${app.id}`}>
        <span className="erp-home-app-icon"><Icon className="h-[19px] w-[19px]" aria-hidden="true" /></span>
        <span className="erp-home-app-label">{app.label}</span>
        {count > 0 && (
          <span
            className="erp-home-app-badge"
            title={`${count}`}
            data-testid={`erp-home-badge-${app.id}`}
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
        {!canReorder && <ArrowUpRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />}
      </button>
      {canReorder && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="erp-home-app-grip"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${app.label}`}
          title={`Reorder ${app.label}`}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/**
 * Clean application launcher — icons only, grouped by category, with no
 * dashboard widgets/statistics underneath. Consolidated business numbers
 * live on the dedicated Overview page (`/overview`), one tap away via its
 * own tile here.
 *
 * `orders`/`customers`/`purchases` are optional pre-fetched lists. Overview
 * (the only current caller that already has them) can pass its own lists
 * down here instead of letting this component refetch — avoids firing
 * duplicate, uncached /orders and /purchases requests (and a second
 * /customers request) when both are mounted back to back.
 *
 * `useSharedData` tells this component those lists are being supplied by the
 * parent and it should NOT fall back to fetching on its own even before the
 * parent's fetch resolves (the lists start out `undefined` for one render
 * while the parent's request is in flight) — without this flag, this
 * component's own mount effect would race ahead and self-fetch anyway before
 * the parent had a chance to pass the real arrays down, defeating the point.
 * Badge counts simply stay at 0 until the shared lists arrive. When
 * `useSharedData` is not set (the normal case — this is its own route now),
 * each list is fetched independently so the component works on its own.
 */
const ErpHomeLauncher = ({
  orders: ordersProp, customers: customersProp, purchases: purchasesProp, useSharedData = false,
} = {}) => {
  const navigate = useNavigate();
  const { user, canAccessModule } = useAuth();
  const name = getUserDisplayName(user);

  const [search, setSearch] = useState('');
  const [crmCount, setCrmCount] = useState(0);
  const [ackData, setAckData] = useState(null);

  const apps = useMemo(() => ERP_HOME_APPS.filter((app) => canAccessModule(app.module)), [canAccessModule]);
  const appsById = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);
  const defaultGroups = useMemo(() => {
    const next = {};
    ERP_HOME_CATEGORIES.forEach((cat) => {
      next[cat.key] = apps.filter((a) => a.group === cat.key).map((a) => a.id);
    });
    return next;
  }, [apps]);

  const { groups, reorderGroup, resetLayout, isCustomized } = useDashboardLayout(user?.id, defaultGroups);

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const hasOrdersProp = Array.isArray(ordersProp);
  const hasCustomersProp = Array.isArray(customersProp);
  const hasPurchasesProp = Array.isArray(purchasesProp);
  // When the parent promises shared data, only fetch a given list ourselves
  // once it's clear the parent isn't going to supply it (it already has, or
  // never will because this list isn't one it tracks). Until then, skip —
  // don't race the parent's own in-flight request with a duplicate one.
  const skipOrdersFetch = useSharedData && !hasOrdersProp;
  const skipCustomersFetch = useSharedData && !hasCustomersProp;
  const skipPurchasesFetch = useSharedData && !hasPurchasesProp;

  const showOrders = canAccessModule('orders');
  const showAcks = canAccessModule('acknowledgments') && !(skipOrdersFetch || skipPurchasesFetch);
  const showCrm = canAccessModule('crm') && !skipCustomersFetch;
  const { orders: syncedOrders } = useLiveOrderData();
  const orderList = hasOrdersProp ? ordersProp : syncedOrders;

  useEffect(() => {
    if (!showCrm) return undefined;
    let cancelled = false;
    const load = hasCustomersProp ? Promise.resolve(customersProp) : customersAPI.getAll().then((res) => res.data);
    load.then((list) => {
      if (!cancelled) setCrmCount(countOpenCrmQueries(asArray(list)));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [showCrm, hasCustomersProp, customersProp]);

  useEffect(() => {
    if (!showAcks) return undefined;
    let cancelled = false;
    const purchases = hasPurchasesProp
      ? Promise.resolve(purchasesProp)
      : purchasesAPI.getAll().then((res) => asArray(res.data)).catch(() => []);
    Promise.all([productsAPI.getInventory(), purchases]).then(([products, purchaseList]) => {
      if (!cancelled) setAckData({ products: asArray(products.data), purchases: purchaseList });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [showAcks, hasPurchasesProp, purchasesProp]);

  const counts = useMemo(() => ({
    orders: showOrders && !skipOrdersFetch ? orderList.filter(isOpenOrder).length : 0,
    crm: showCrm ? crmCount : 0,
    acks: showAcks && ackData
      ? buildPurchaseNeeds({ orders: orderList, ...ackData }).length
        + buildLowQuantityAlerts({ products: ackData.products }).length
      : 0,
  }), [orderList, showOrders, skipOrdersFetch, showCrm, crmCount, showAcks, ackData]);

  const badgeFor = (app) => counts[app.id] || 0;
  const openApp = (app) => navigate(app.path);
  const searchTerms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const isSearching = searchTerms.length > 0;

  const handleDragEnd = (group) => ({ active, over }) => {
    if (over && active.id !== over.id) reorderGroup(group, active.id, over.id);
  };

  const renderGrid = (list, group) => (
    <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd(group)}>
      <SortableContext items={list.map((app) => app.id)} strategy={rectSortingStrategy}>
        <div className="erp-home-grid">
          {list.map((app) => (
            <SortableApp key={app.id} app={app} count={badgeFor(app)} onOpen={openApp} canReorder={!isSearching} />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );

  const categorySections = ERP_HOME_CATEGORIES
    .map((cat) => ({
      ...cat,
      list: (groups[cat.key] || []).map((id) => appsById.get(id)).filter((app) => {
        if (!app) return false;
        const words = `${app.label} ${app.id} ${app.module} ${app.path} ${cat.label}`.toLowerCase();
        return searchTerms.every((term) => words.includes(term));
      }),
    }))
    .filter((cat) => cat.list.length > 0);

  const summaries = [
    showOrders && { label: 'Open orders', value: counts.orders, icon: ShoppingCart, path: '/orders' },
    showAcks && { label: 'Stock & purchase alerts', value: counts.acks, icon: ClipboardList, path: '/acknowledgments' },
    showCrm && { label: 'Open CRM queries', value: counts.crm, icon: MessageSquare, path: '/crm' },
  ].filter(Boolean);

  return (
    <div className="erp-home-page" data-testid="erp-home-launcher" aria-label="ERP apps">
      <section className="erp-home-hero">
        <div className="erp-home-hero-copy">
          <h1 className="erp-home-headline">Welcome, {name}</h1>
          <p>Manage orders, stock, and payments from your workspace.</p>
          <div className="flex flex-wrap gap-2">
            {showOrders && (
              <button className="erp-hero-primary" type="button" onClick={() => navigate('/orders/new')}>
                <Plus className="h-4 w-4" /> New order
              </button>
            )}
            {canAccessModule('dashboard') && (
              <button className="erp-hero-secondary" type="button" onClick={() => navigate('/overview')}>
                <LayoutDashboard className="h-4 w-4" /> Overview
              </button>
            )}
          </div>
        </div>
      </section>

      {summaries.length > 0 && (
        <div className="erp-home-summary" aria-label="Open work">
          {summaries.map(({ label, value, icon: Icon, path }) => (
            <button type="button" key={path} className="erp-home-summary-card" onClick={() => navigate(path)}>
              <span className="erp-home-summary-icon"><Icon className="h-[19px] w-[19px]" aria-hidden="true" /></span>
              <span className="min-w-0"><span className="erp-home-summary-label">{label}</span><strong>{value}</strong></span>
              <ArrowRight className="erp-home-summary-arrow h-4 w-4" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      <section className="erp-home-panel" data-testid="erp-home-window" aria-labelledby="workspace-apps-title">
        <div className="erp-home-panel-bar">
          <h2 id="workspace-apps-title">Your apps</h2>
          <div className="erp-home-controls">
            {isCustomized && (
              <button
                type="button"
                onClick={resetLayout}
                className="erp-reset-layout"
                data-testid="erp-home-reset-layout"
                title="Reset to the default app order"
              >
                <RotateCcw className="h-4 w-4" /> Reset layout
              </button>
            )}
            <div className="erp-home-search">
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <input type="search" aria-label="Find an app" placeholder="Find an app…" value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Escape') setSearch(''); }} />
              {search && <button type="button" aria-label="Clear app search" onClick={() => setSearch('')}><X className="h-4 w-4" /></button>}
            </div>
          </div>
        </div>
        {categorySections.length ? categorySections.map((cat) => (
          <section className="erp-home-category" key={cat.key}>
            <h3>{cat.label}</h3>
            {renderGrid(cat.list, cat.key)}
          </section>
        )) : (
          <p className="erp-home-empty" role="status">{isSearching ? 'No apps match your search.' : 'No apps are available for your role.'}</p>
        )}
      </section>
    </div>
  );
};

export default ErpHomeLauncher;
