import { todayKey } from '@/utils/today';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { dashboardAPI, ordersAPI, invoicesAPI, expensesAPI, paymentsAPI, customersAPI, purchasesAPI, tasksAPI } from '@/services/api';
import { toast } from 'sonner';
import { asApiList, buildDashboardFromLists, dashboardLooksEmpty } from '@/utils/dashboardFromLists';
import { useAuth, getUserDisplayName } from '@/context/AuthContext';
import { useBrand } from '@/context/BrandContext';
import { getLiveSnapshot, saveLiveSnapshot, useLiveRefresh } from '@/hooks/useLiveRefresh';
import { tokenStorage } from '@/services/tokenStorage';
import { financeDateRanges } from '@/utils/financeSummary';
import { hasFullAccess } from '@/utils/permissions';
import FinanceSummary from '@/components/shared/FinanceSummary';
import InventoryModeTag from '@/components/modules/dashboard/InventoryModeTag';
import { formatCurrency, formatDate, getStatusColor } from '@/utils/helpers';
import {
  ShoppingCart, CheckCircle, Users, Activity, FileText, FileSpreadsheet,
  ArrowRight, Plus, Store, AlertTriangle, Search,
  Palette, Printer, PackageCheck, Sparkles, Calculator, ListTodo, Megaphone
} from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar
} from 'recharts';

const PIPELINE = [
  { key: 'designingOrders', label: 'Design / Proof', icon: Palette, tint: '#8B5CF6', match: (s) => /design|proof/i.test(s) },
  { key: 'printingOrders', label: 'Production', icon: Printer, tint: '#F59E0B', match: (s) => /print|finish|pack/i.test(s) },
  { key: 'readyOrders', label: 'Ready', icon: PackageCheck, tint: '#0EA5E9', match: (s) => /^ready/i.test(s) },
  { key: 'completedOrders', label: 'Delivered', icon: CheckCircle, tint: '#10B981', match: (s) => /^delivered/i.test(s) },
];

const QUICK_ACTIONS = [
  { label: 'New Order', path: '/orders/new', module: 'orders', icon: Plus, tint: '#c84208' },
  { label: 'POS Sale', path: '/pos', module: 'pos', icon: Store, tint: '#3c312a' },
  { label: 'Quotation', path: '/quotations/new', module: 'quotations', icon: FileText, tint: '#3c312a' },
  { label: 'Invoice', path: '/invoices/new', module: 'invoices', icon: FileSpreadsheet, tint: '#3c312a' },
  { label: 'Customer', path: '/customers', module: 'customers', icon: Users, tint: '#3c312a' },
  { label: 'Cost Calc', path: '/calculator', module: 'calculator', icon: Calculator, tint: '#3c312a' },
];

function greetingForHour(h) {
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

const MetricTile = ({ label, value, sub, icon: Icon, tint, onClick, testId }) => (
  <button
    type="button"
    data-testid={testId}
    onClick={onClick}
    disabled={!onClick}
    className={`erp-kpi text-left w-full ${
      onClick ? 'cursor-pointer' : 'cursor-default'
    }`}
    style={{
      background: `linear-gradient(155deg, ${tint}12 0%, #ffffff 52%)`,
      borderColor: `${tint}28`,
    }}
  >
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">{label}</p>
        <p className="mt-1.5 font-display text-xl sm:text-2xl font-bold text-ink break-words">{value}</p>
        {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
      </div>
      <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-sm" style={{ backgroundColor: tint }}>
        <Icon className="h-5 w-5 text-white" />
      </div>
    </div>
  </button>
);

const Panel = ({ title, subtitle, action, children, className = '', testId }) => (
  <div className={`erp-panel ${className}`} data-testid={testId}>
    <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-black/[0.05]">
      <div className="min-w-0">
        <h3 className="font-display text-sm font-bold text-ink">{title}</h3>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
    <div className="p-4 sm:p-5">{children}</div>
  </div>
);

const Overview = () => {
  const navigate = useNavigate();
  const { user, canAccessModule } = useAuth();
  const { primary } = useBrand();
  const brand = primary || '#c84208';

  const quickActions = useMemo(
    () => QUICK_ACTIONS.filter((a) => canAccessModule(a.module)),
    [canAccessModule]
  );

  const goIfAllowed = useCallback((path, moduleKey) => {
    if (!canAccessModule(moduleKey)) return;
    navigate(path);
  }, [canAccessModule, navigate]);

  // Admins see the calendar month so far, starting again on the 1st. Others keep every open order.
  const monthly = hasFullAccess(user);
  const { from, to } = financeDateRanges()[monthly ? 'month' : 'all'];
  const snapshotKey = `overview:${from}:${to}`;
  const savedOverview = getLiveSnapshot(snapshotKey)?.value;
  const [loading, setLoading] = useState(() => !savedOverview);
  const [jumpQuery, setJumpQuery] = useState('');
  const [stats, setStats] = useState({
    totalQuotations: 0, totalOrders: 0, totalInvoices: 0,
    pendingOrders: 0, completedOrders: 0, readyOrders: 0,
    designingOrders: 0, printingOrders: 0,
    revenue: 0, expenses: 0, receivables: 0, collected: 0, payables: 0,
    activeCustomers: 0, fulfillmentRate: 0, collectionRate: 0,
    ...savedOverview?.stats,
  });
  const [recentOrders, setRecentOrders] = useState(() => savedOverview?.recentOrders || []);
  const [attention, setAttention] = useState(() => savedOverview?.attention || []);
  const [chartData, setChartData] = useState(() => savedOverview?.charts || { monthlySales: [], orderStatus: [] });
  const [loadError, setLoadError] = useState('');
  const [taskSummary, setTaskSummary] = useState(null);

  const overviewRequest = useRef(0);
  const fetchOverviewData = useCallback(async (background = false) => {
    const request = ++overviewRequest.current;
    const token = tokenStorage.getToken();
    if (!background) {
      setLoading(true);
      setLoadError('');
    }
    const applyBundle = (bundle) => {
      if (request !== overviewRequest.current || !bundle?.stats) return false;
      saveLiveSnapshot(snapshotKey, bundle, token);
      setLoadError('');
      setStats((prev) => ({ ...prev, ...bundle.stats }));
      if (bundle.charts) setChartData(bundle.charts);
      setRecentOrders(Array.isArray(bundle.recentOrders) ? bundle.recentOrders : []);
      setAttention(Array.isArray(bundle.attention) ? bundle.attention : []);
      return true;
    };

    let bootErr = null;
    let bootBundle = null;
    try {
      const boot = await dashboardAPI.bootstrap(from ? { from, to } : undefined);
      const data = boot.data?.stats ? boot.data : (boot.data?.data || boot.data || {});
      if (data?.stats) bootBundle = data;
      else if (data && data.totalOrders != null) bootBundle = { stats: data, charts: data.charts, recentOrders: data.recentOrders, attention: data.attention };
    } catch (error) {
      bootErr = error;
      console.error('Overview bootstrap failed', error);
    }

    // Bootstrap already runs the orders/customers/expenses/purchases/invoices/
    // payments reads server-side (cached a few seconds server-side too — see
    // dispatch.js getDashboardRawData). When it comes back with real numbers
    // there is nothing left to do here. Only fall back to re-fetching every
    // list and recomputing client-side when bootstrap failed or returned
    // nothing usable.
    if (request !== overviewRequest.current) return;
    try {
      if (bootBundle) {
        return applyBundle(bootBundle);
      } else if (!background) {
        const [ordersRes, invRes, expRes, payRes, custRes, purchRes] = await Promise.all([
          ordersAPI.getAll().catch(() => null),
          invoicesAPI.getAll().catch(() => null),
          expensesAPI.getAll().catch(() => null),
          paymentsAPI.getAll().catch(() => null),
          customersAPI.getAll().catch(() => null),
          purchasesAPI.getAll().catch(() => null),
        ]);
        const live = buildDashboardFromLists({
          orders: asApiList(ordersRes),
          invoices: asApiList(invRes),
          expenses: asApiList(expRes),
          payments: asApiList(payRes),
          customers: asApiList(custRes),
          purchases: asApiList(purchRes),
          from,
          to,
        });
        if (request !== overviewRequest.current) return;
        const liveHasData = !dashboardLooksEmpty(live.stats, live.recentOrders);
        applyBundle(live);
        if (!liveHasData) {
          const msg = bootErr?.response?.data?.message
            || bootErr?.message
            || 'Dashboard loaded but no orders/invoices were returned.';
          setLoadError(msg);
        }
        return liveHasData;
      }
    } catch (fallbackErr) {
      if (bootBundle) applyBundle(bootBundle);
      else {
        const msg = fallbackErr?.response?.data?.message
          || fallbackErr?.message
          || bootErr?.response?.data?.message
          || 'Dashboard could not load.';
        setLoadError(msg);
        toast.error(msg);
      }
    } finally {
      if (request === overviewRequest.current) setLoading(false);
    }
  }, [from, to, snapshotKey]);

  const retryOverview = useLiveRefresh('accounting', fetchOverviewData, 7000, snapshotKey);

  useEffect(() => {
    if (!canAccessModule('tasks')) {
      setTaskSummary(null);
      return undefined;
    }
    let cancelled = false;
    tasksAPI.getAll()
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.data) ? res.data : [];
        const today = todayKey();
        setTaskSummary({
          pending: list.filter((t) => t.status === 'Pending').length,
          progress: list.filter((t) => t.status === 'In Progress').length,
          overdue: list.filter((t) => {
            const d = String(t.deadline || '').slice(0, 10);
            return d && d < today && t.status !== 'Completed' && t.status !== 'Cancelled';
          }).length,
        });
      })
      .catch(() => {
        if (!cancelled) setTaskSummary(null);
      });
    return () => { cancelled = true; };
  }, [canAccessModule]);

  const displayName = getUserDisplayName(user);
  const greeting = greetingForHour(new Date().getHours());
  const todayLabel = new Date().toLocaleDateString('en-PK', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

  const pipelineCounts = useMemo(() => {
    const fromStats = {
      designingOrders: Number(stats.designingOrders || 0),
      printingOrders: Number(stats.printingOrders || 0),
      readyOrders: Number(stats.readyOrders || 0),
      completedOrders: Number(stats.completedOrders || 0),
    };
    // Fallback from status chart if bootstrap older
    if (!fromStats.designingOrders && !fromStats.printingOrders && !fromStats.readyOrders) {
      (chartData.orderStatus || []).forEach((row) => {
        PIPELINE.forEach((p) => {
          if (p.match(row.name)) fromStats[p.key] += Number(row.value || 0);
        });
      });
    }
    return fromStats;
  }, [stats, chartData.orderStatus]);

  const pipelineTotal = Math.max(
    1,
    pipelineCounts.designingOrders
      + pipelineCounts.printingOrders
      + pipelineCounts.readyOrders
      + pipelineCounts.completedOrders
  );

  const handleJump = (e) => {
    e.preventDefault();
    const q = jumpQuery.trim().toLowerCase();
    if (!q) return;
    const hit = recentOrders.find((o) =>
      String(o.orderId || '').toLowerCase().includes(q)
      || String(o.trackingNumber || '').toLowerCase().includes(q)
      || String(o.customerName || '').toLowerCase().includes(q)
      || String(o.customerPhone || '').includes(q)
    ) || attention.find((o) =>
      String(o.orderId || '').toLowerCase().includes(q)
      || String(o.trackingNumber || '').toLowerCase().includes(q)
      || String(o.customerName || '').toLowerCase().includes(q)
    );
    if (hit?.id) navigate(`/orders/${hit.id}/edit`);
    else navigate(`/orders?search=${encodeURIComponent(jumpQuery.trim())}`);
  };

  const canSeeOrders = canAccessModule('orders');

  const documentTiles = [
    { key: 'quotations', testId: 'stat-total-quotations', label: 'Quotations', value: stats.totalQuotations || 0, icon: FileText, tint: '#493b31', module: 'quotations' },
    { key: 'orders', testId: 'stat-total-orders', label: 'Orders', value: stats.totalOrders || 0, sub: `${stats.pendingOrders || 0} in pipeline`, icon: ShoppingCart, tint: brand, module: 'orders' },
    { key: 'invoices', testId: 'stat-total-invoices', label: 'Invoices', value: stats.totalInvoices || 0, icon: FileSpreadsheet, tint: '#493b31', module: 'invoices' },
    { key: 'customers', testId: 'stat-customers', label: 'Customers', value: stats.activeCustomers || 0, sub: monthly ? 'ordered this month' : undefined, icon: Users, tint: '#493b31', module: 'customers' },
  ].filter((t) => canAccessModule(t.module));

  return (
    <div className="erp-page space-y-5 relative" data-testid="overview">
      <InventoryModeTag />
      {loading && (
        <div className="absolute inset-0 z-10 bg-white/50 backdrop-blur-[1px] rounded-2xl pointer-events-none" />
      )}
      {loadError && (
        <div
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          data-testid="dashboard-load-error"
        >
          <p className="text-sm text-amber-900">{loadError}</p>
          <Button type="button" size="sm" onClick={retryOverview} disabled={loading}>
            Retry
          </Button>
        </div>
      )}
      {/* Command hero — ink + brand accent */}
      <div className="erp-page-banner erp-page-banner--shell erp-overview-hero">
        <div className="relative p-5 sm:p-6">
          <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-5">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-white/65">
                <Sparkles className="h-3.5 w-3.5" style={{ color: brand }} strokeWidth={2.25} />
                Dashboard
              </div>
              <h1 className="mt-2 font-display text-2xl sm:text-3xl lg:text-[2.1rem] font-bold leading-tight tracking-tight">
                {greeting}, {displayName}
              </h1>
              <p className="mt-1 text-sm text-white/70">{todayLabel}</p>
              <Button asChild variant="outline" size="sm" className="mt-3 bg-white text-ink max-md:hidden">
                <a href="/amz-erp-office-installer-v3.zip" download>Download &amp; Install Office ERP</a>
              </Button>
            </div>

            {canSeeOrders && (
              <form onSubmit={handleJump} className="flex gap-2 xl:w-96">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 pointer-events-none"
                    style={{ color: brand }}
                    strokeWidth={2.5}
                  />
                  <Input
                    value={jumpQuery}
                    onChange={(e) => setJumpQuery(e.target.value)}
                    placeholder="Find order / tracking / customer"
                    className="pl-9 h-10 w-full bg-white border-0 text-ink placeholder:text-slate-400 shadow-sm rounded-xl"
                  />
                </div>
                <Button
                  type="submit"
                  className="h-10 shrink-0 bg-[var(--erp-orange-highlight)] text-[#241208] font-bold shadow-sm rounded-xl"
                >
                  Go
                </Button>
              </form>
            )}
          </div>

          <FinanceSummary dark period={monthly ? 'month' : 'week'} />
        </div>
      </div>

      {taskSummary && (
        <button
          type="button"
          onClick={() => goIfAllowed('/tasks', 'tasks')}
          className="erp-panel w-full text-left px-4 py-3 flex flex-wrap items-center gap-4 hover:shadow-md transition-shadow"
          data-testid="dashboard-tasks"
        >
          <ListTodo className="h-5 w-5 text-slate-600" />
          <span className="font-semibold text-ink">Internal tasks</span>
          <span className="text-sm text-amber-700">{taskSummary.pending} pending</span>
          <span className="text-sm text-sky-700">{taskSummary.progress} in progress</span>
          <span className="text-sm text-rose-700">{taskSummary.overdue} overdue</span>
          <ArrowRight className="h-4 w-4 text-slate-300 ml-auto" />
        </button>
      )}

      {quickActions.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Quick actions</h2>
          </div>
          <div className="flex flex-nowrap items-stretch gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {quickActions.map((a) => {
              const Icon = a.icon;
              return (
                <button
                  key={a.path}
                  type="button"
                  onClick={() => navigate(a.path)}
                  className="group inline-flex items-center gap-2.5 shrink-0 rounded-xl border border-black/[0.06] bg-white px-3 py-2.5 text-left hover:shadow-md hover:border-orange-200/80 transition-all"
                >
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                    style={{ backgroundColor: a.tint }}
                  >
                    <Icon className="h-4 w-4 text-white" />
                  </div>
                  <span className="text-sm font-semibold text-ink whitespace-nowrap">{a.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-orange-400 shrink-0 transition-colors" />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Documents + health */}
      {documentTiles.length > 0 && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {documentTiles.map((t) => (
            <MetricTile
              key={t.key}
              testId={t.testId}
              label={t.label}
              value={t.value}
              sub={t.sub}
              icon={t.icon}
              tint={t.tint}
              onClick={() => goIfAllowed(
                t.module === 'orders' ? '/orders'
                  : t.module === 'quotations' ? '/quotations'
                    : t.module === 'invoices' ? '/invoices' : '/customers',
                t.module
              )}
            />
          ))}
        </section>
      )}

      {/* Pipeline + Attention */}
      {canSeeOrders && (
        <section className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <Panel
            className="lg:col-span-3"
            testId="pipeline-panel"
            title="Order pipeline"
            subtitle={monthly ? 'Orders placed this month' : 'Where work sits right now'}
            action={
              <Badge className="bg-orange-50 text-orange-600 border border-orange-100 hover:bg-orange-50">
                <Activity className="h-3 w-3 mr-1" />Live
              </Badge>
            }
          >
            <div className="space-y-4">
              {PIPELINE.map((stage) => {
                const Icon = stage.icon;
                const count = pipelineCounts[stage.key] || 0;
                const pct = Math.round((count / pipelineTotal) * 100);
                return (
                  <button
                    key={stage.key}
                    type="button"
                    onClick={() => navigate('/orders')}
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center"
                          style={{ backgroundColor: `${stage.tint}22`, color: stage.tint }}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-sm font-medium text-gray-800">{stage.label}</span>
                      </div>
                      <span className="text-sm font-bold text-gray-900">{count}</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: stage.tint }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-amber-50 p-3">
                <p className="text-[10px] uppercase text-amber-700 font-semibold">Pending</p>
                <p className="text-lg font-bold text-amber-800" data-testid="stat-pending">{stats.pendingOrders || 0}</p>
              </div>
              <div className="rounded-xl bg-sky-50 p-3">
                <p className="text-[10px] uppercase text-sky-700 font-semibold">Ready</p>
                <p className="text-lg font-bold text-sky-800">{stats.readyOrders || 0}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3">
                <p className="text-[10px] uppercase text-emerald-700 font-semibold">Delivered</p>
                <p className="text-lg font-bold text-emerald-800" data-testid="stat-completed">{stats.completedOrders || 0}</p>
              </div>
              <div className="rounded-xl bg-orange-50 p-3">
                <p className="text-[10px] uppercase text-orange-700 font-semibold">Fulfillment</p>
                <p className="text-lg font-bold text-orange-800">{stats.fulfillmentRate || 0}%</p>
              </div>
            </div>
          </Panel>

          <Panel
            className="lg:col-span-2"
            testId="attention-panel"
            title="Needs attention"
            subtitle={monthly ? 'This month: ready, late or unpaid' : 'Ready or unpaid balances'}
            action={<AlertTriangle className="h-4 w-4 text-amber-500" />}
          >
            {attention.length === 0 ? (
              <div className="text-center py-10 text-sm text-gray-500">
                All clear — nothing urgent right now.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {attention.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => navigate(`/orders/${o.id}/edit`)}
                    className="w-full flex items-start justify-between gap-3 rounded-xl border border-gray-100 p-3 hover:bg-orange-50/50 hover:border-orange-200 transition-colors text-left"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{o.orderId}</p>
                      <p className="text-xs text-gray-500 truncate">{o.customerName}</p>
                      <div className="mt-1.5">
                        <Badge className={`${getStatusColor(o.status)} text-[10px]`}>{o.status}</Badge>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs text-gray-400">Balance</p>
                      <p className="text-sm font-bold text-rose-600">
                        {formatCurrency(o.balanceAmount || o.balance || 0)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </section>
      )}

      {/* Charts */}
      {canSeeOrders && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Panel
            className="lg:col-span-2"
            testId="monthly-sales-chart"
            title={monthly ? 'Sales this month' : 'Monthly sales'}
            subtitle={monthly ? 'Order value for each day of the month' : 'Last 6 months revenue & order volume'}
          >
            {monthly ? (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={chartData.dailySales || []} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e8ded4" vertical={false} />
                  <XAxis dataKey="day" stroke="#83766a" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis
                    stroke="#83766a"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `Rs ${(v / 1000).toFixed(0)}k`}
                  />
                  <Tooltip
                    contentStyle={{ background: '#2a231e', border: 'none', borderRadius: 8, color: '#fff' }}
                    itemStyle={{ color: '#fff' }}
                    labelFormatter={(day, rows) => formatDate(rows?.[0]?.payload?.key) || day}
                    formatter={(v) => [formatCurrency(v), 'Sales']}
                  />
                  <Bar dataKey="sales" fill={brand} radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            ) : (chartData.monthlySales || []).length === 0 ? (
              <div className="h-[280px] flex items-center justify-center text-sm text-gray-400">
                No sales trend data yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart data={chartData.monthlySales} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dashSalesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={brand} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={brand} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e8ded4" vertical={false} />
                  <XAxis dataKey="month" stroke="#83766a" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis
                    stroke="#83766a"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `Rs ${(v / 1000).toFixed(0)}k`}
                  />
                  <Tooltip
                    contentStyle={{ background: '#2a231e', border: 'none', borderRadius: 8, color: '#fff' }}
                    formatter={(v, name) => (name === 'sales' ? formatCurrency(v) : v)}
                  />
                  <Area type="monotone" dataKey="sales" stroke={brand} strokeWidth={2.5} fill="url(#dashSalesFill)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </Panel>

          <Panel testId="order-status-chart" title="Status mix" subtitle={monthly ? 'This month’s orders by stage' : 'Orders by stage'}>
            {(chartData.orderStatus || []).length === 0 ? (
              <div className="h-[280px] flex items-center justify-center text-sm text-gray-400">No status data.</div>
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={chartData.orderStatus} layout="vertical" margin={{ left: 8, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e8ded4" horizontal={false} />
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={90}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip contentStyle={{ background: '#2a231e', border: 'none', borderRadius: 8, color: '#fff' }} />
                  <Bar dataKey="value" fill={brand} radius={[0, 6, 6, 0]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Panel>
        </section>
      )}
    </div>
  );
};

export default Overview;
