import {
  Activity, Quote, ShoppingCart, FileText, Users, Kanban, Store, ClipboardCheck, ShoppingBag, Warehouse, UsersRound, KeyRound, Calculator, ListTodo, CreditCard, BarChart3, Settings, Printer, PackageOpen, Boxes, SlidersHorizontal, Building2, Truck, ReceiptText, Wallet, TrendingDown,
} from 'lucide-react';

/** Every screen in the main menu, shared by the sidebar and the phone menu. */
export const menuGroups = [
  {
    id: 'overview',
    label: null,
    items: [
      { icon: Activity, label: 'Dashboard', path: '/overview', module: 'dashboard', testId: 'nav-overview' },
    ],
  },
  {
    id: 'sales',
    label: 'Sales',
    items: [
      { icon: Quote, label: 'Quotation', path: '/quotations', module: 'quotations', testId: 'nav-quotations' },
      { icon: ShoppingCart, label: 'Orders', path: '/orders', module: 'orders', testId: 'nav-orders' },
      { icon: FileText, label: 'Invoices', path: '/invoices', module: 'invoices', testId: 'nav-invoices' },
      { icon: Users, label: 'Customers', path: '/customers', module: 'customers', testId: 'nav-customers' },
      { icon: Kanban, label: 'CRM', path: '/crm', module: 'crm', testId: 'nav-crm' },
      {
        icon: Store,
        label: 'POS',
        path: '/pos',
        module: 'pos',
        testId: 'nav-pos',
        children: [
          { icon: Store, label: 'POS Counter', path: '/pos', module: 'pos' },
          { icon: SlidersHorizontal, label: 'POS settings', path: '/pos/settings', module: 'pos' },
          { icon: ReceiptText, label: 'POS statement', path: '/accounts/pos-statement', module: 'accounts' },
        ],
      },
    ],
  },
  {
    id: 'lab',
    label: 'Printing Lab',
    items: [
      { icon: Printer, label: 'Custom Printing Jobs', path: '/lab/jobs', module: 'lab', testId: 'nav-lab-jobs' },
      { icon: ListTodo, label: 'Your Tasks', path: '/lab/tasks', module: 'lab', testId: 'nav-lab-tasks' },
    ],
  },
  {
    id: 'ops',
    label: 'Operations',
    items: [
      { icon: ClipboardCheck, label: 'Acknowledgments', path: '/acknowledgments', module: 'acknowledgments', testId: 'nav-acknowledgments' },
      {
        icon: ShoppingBag,
        label: 'Purchases',
        path: '/purchases',
        module: 'purchases',
        testId: 'nav-purchases',
        children: [
          { icon: Building2, label: 'Company Assets', path: '/purchases/assets', module: 'purchases', testId: 'nav-company-assets' },
          { icon: ShoppingBag, label: 'Purchase orders', path: '/purchases', module: 'purchases', testId: 'nav-purchase-orders' },
          { icon: Truck, label: 'Vendors', path: '/purchases/vendors', module: 'vendors', testId: 'nav-purchase-vendors' },
        ],
      },
      {
        icon: Warehouse,
        label: 'Warehouse',
        path: '/warehouse',
        module: 'warehouse',
        testId: 'nav-warehouse',
        children: [
          { icon: PackageOpen, label: 'Products', path: '/warehouse/products', module: 'warehouse' },
          { icon: Boxes, label: 'Inventory', path: '/warehouse/inventory', module: 'warehouse' },
          { icon: SlidersHorizontal, label: 'Inventory settings', path: '/warehouse/inventory/settings', module: 'warehouse' },
        ],
      },
      {
        icon: UsersRound,
        label: 'HR',
        path: '/hr',
        module: 'hr',
        testId: 'nav-hr',
        children: [
          { icon: UsersRound, label: 'Employees', path: '/hr/employees', module: 'hr' },
          { icon: KeyRound, label: 'ERP access', path: '/hr/access', module: 'hr' },
        ],
      },
      {
        icon: Calculator,
        label: 'Cost Calculator',
        path: '/calculator',
        module: 'calculator',
        testId: 'nav-calculator',
        children: [
          { icon: Calculator, label: 'Calculator', path: '/calculator', module: 'calculator' },
          { icon: SlidersHorizontal, label: 'Cost rates', path: '/calculator/rates', module: 'costs', testId: 'nav-cost-rates' },
        ],
      },
    ],
  },
  {
    id: 'comms',
    label: null,
    items: [
      { icon: Kanban, label: 'Internal Tasks', path: '/tasks', module: 'tasks', testId: 'nav-tasks' },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    items: [
      {
        icon: CreditCard,
        label: 'Accounts',
        path: '/accounts',
        module: 'accounts',
        testId: 'nav-accounts',
        ownPage: true,
        children: [
          { icon: Wallet, label: 'Payments', path: '/accounts/payments', module: 'accounts' },
          { icon: TrendingDown, label: 'Expenses', path: '/accounts/expenses', module: 'accounts' },
          { icon: ReceiptText, label: 'POS statement', path: '/accounts/pos-statement', module: 'accounts' },
        ],
      },
      { icon: BarChart3, label: 'Reports', path: '/reports', module: 'reports', testId: 'nav-reports' },
    ],
  },
  {
    id: 'system',
    label: 'System',
    items: [
      { icon: Settings, label: 'Settings', path: '/settings', module: 'settings', testId: 'nav-settings' },
    ],
  },
];

/** The menu groups and entries this user may open. */
export function visibleMenuGroups(canAccessModule) {
  return menuGroups
    .map((group) => ({
      ...group,
      items: group.items
        .map((item) => {
          if (!item.children) return canAccessModule(item.module) ? item : null;
          const children = item.children.filter((c) => canAccessModule(c.module || item.module));
          // A login that may open only the main page of a menu gets a plain link.
          if (children.length === 1 && children[0].path === item.path) return { ...item, children: undefined };
          return children.length ? { ...item, children } : null;
        })
        .filter(Boolean),
    }))
    .filter((group) => group.items.length);
}

const TITLE_MAP = [
  { match: '/overview', title: 'Dashboard' },
  { match: '/dashboard', title: 'Dashboard' },
  { match: '/quotations', title: 'Quotations' },
  { match: '/orders', title: 'Orders' },
  { match: '/invoices', title: 'Invoices' },
  { match: '/customers', title: 'Customers' },
  { match: '/crm', title: 'CRM' },
  { match: '/acknowledgments', title: 'Acknowledgments' },
  { match: '/acknowledgements', title: 'Acknowledgments' },
  { match: '/lab', title: 'Printing Lab' },
  { match: '/tasks', title: 'Internal Tasks' },
  { match: '/purchases/vendors', title: 'Vendors' },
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
  { match: '/calculator/rates', title: 'Cost rates' },
  { match: '/calculator', title: 'Cost Calculator' },
  { match: '/accounts/payments', title: 'Payments' },
  { match: '/accounts/expenses', title: 'Expenses' },
  { match: '/accounts', title: 'Accounts' },
  { match: '/reports', title: 'Reports' },
  { match: '/settings', title: 'Settings' },
];

export function titleForPath(pathname) {
  return TITLE_MAP.find((t) => pathname.startsWith(t.match))?.title || '';
}

/** Titles of the screens inside a section, for the phone's title bar. */
const INNER_TITLES = [
  [/^\/orders\/new$/, 'New order'],
  [/^\/orders\/[^/]+\/edit$/, 'Edit order'],
  [/^\/orders\/(delivery-slips|[^/]+\/delivery-slip)$/, 'Delivery slips'],
  [/^\/quotations\/new$/, 'New quotation'],
  [/^\/quotations\/[^/]+\/edit$/, 'Edit quotation'],
  [/^\/quotations\/[^/]+\/print$/, 'Print quotation'],
  [/^\/invoices\/new$/, 'New invoice'],
  [/^\/invoices\/[^/]+\/edit$/, 'Edit invoice'],
  [/^\/invoices\/[^/]+$/, 'Invoice'],
  [/^\/purchases\/assets$/, 'Company assets'],
  [/^\/purchases\/orders\/[^/]+$/, 'Purchase order'],
  [/^\/purchases\/vendors\/[^/]+$/, 'Vendor statement'],
  [/^\/hr\/access/, 'ERP access'],
  [/^\/hr/, 'Employees'],
];

export function phoneTitleForPath(pathname) {
  return INNER_TITLES.find(([match]) => match.test(pathname))?.[1] || titleForPath(pathname);
}

/** Where the phone's back arrow goes. */
export function parentPath(pathname) {
  const section = pathname.match(/^\/(orders|quotations|invoices)\/./)?.[1];
  if (section) return `/${section}`;
  if (pathname.startsWith('/purchases/orders/')) return '/purchases';
  if (pathname.startsWith('/pos/settings')) return '/pos';
  if (pathname.startsWith('/calculator/')) return '/calculator';
  if (pathname.startsWith('/warehouse/inventory/settings')) return '/warehouse/inventory';
  return '/overview';
}

/** Screens with their own bar at the bottom, where the phone's tabs step aside. */
export const isPhoneFormPath = (pathname) => pathname === '/settings'
  || /^\/(orders|quotations|invoices)\/(new|[^/]+\/edit)$/.test(pathname);

const TAB_ORDER = ['/orders', '/invoices', '/pos', '/customers', '/crm', '/purchases', '/reports', '/lab/jobs', '/lab/tasks', '/acknowledgments'];

/** The two screens beside Home in the phone's bottom tabs: the first two this user may open. */
export function phoneTabs(canAccessModule) {
  const items = visibleMenuGroups(canAccessModule).flatMap((group) => group.items);
  return TAB_ORDER.map((path) => items.find((item) => item.path === path)).filter(Boolean).slice(0, 2)
    .map((item) => (item.path === '/acknowledgments' ? { ...item, label: 'Alerts' } : item))
    .map((item) => ({ '/lab/jobs': { ...item, label: 'Jobs' }, '/lab/tasks': { ...item, label: 'Tasks' } }[item.path] || item));
}
