import {
  LayoutDashboard, Quote, ShoppingCart, Ticket, FileText, Users, Kanban, Store,
  ClipboardCheck, ShoppingBag, Warehouse, UsersRound, Calculator, ListTodo,
  Megaphone, CreditCard, BarChart3, Settings, Wallet, Receipt, Package,
} from 'lucide-react';

export const ERP_LEGAL_NAME = 'Amazon Printings (PVT) Ltd';

/**
 * Category order + labels for the app launcher grid. Each app below carries
 * a `group` matching one of these keys, grouped the same way the sidebar
 * already groups its menu (Sales / Operations / Finance / ...) so the two
 * navigation surfaces stay mentally consistent.
 */
export const ERP_HOME_CATEGORIES = [
  { key: 'overview', label: 'Overview' },
  { key: 'sales', label: 'Sales' },
  { key: 'operations', label: 'Operations' },
  { key: 'finance', label: 'Finance' },
  { key: 'comms', label: 'Communication' },
  { key: 'system', label: 'System' },
];

/** Same ERP modules as the sidebar — icons only, no feature changes. */
export const ERP_HOME_APPS = [
  { id: 'overview', label: 'Overview', path: '/overview', module: 'dashboard', icon: LayoutDashboard, group: 'overview' },

  { id: 'quotations', label: 'Quotations', path: '/quotations', module: 'quotations', icon: Quote, group: 'sales' },
  { id: 'orders', label: 'Orders', path: '/orders', module: 'orders', icon: ShoppingCart, group: 'sales' },
  { id: 'tokens', label: 'Tokens', path: '/tokens', module: 'tokens', icon: Ticket, group: 'sales' },
  { id: 'pos', label: 'POS', path: '/pos', module: 'pos', icon: Store, group: 'sales' },
  { id: 'invoices', label: 'Invoices', path: '/invoices', module: 'invoices', icon: FileText, group: 'sales' },
  { id: 'customers', label: 'Customers', path: '/customers', module: 'customers', icon: Users, group: 'sales' },
  { id: 'crm', label: 'CRM', path: '/crm', module: 'crm', icon: Kanban, group: 'sales' },

  { id: 'acks', label: 'Acknowledgments', path: '/acknowledgments', module: 'acknowledgments', icon: ClipboardCheck, group: 'operations' },
  { id: 'purchases', label: 'Purchases', path: '/purchases', module: 'purchases', icon: ShoppingBag, group: 'operations' },
  { id: 'inventory', label: 'Inventory', path: '/warehouse/inventory', module: 'warehouse', icon: Warehouse, group: 'operations' },
  { id: 'products', label: 'Products', path: '/warehouse/products', module: 'warehouse', icon: Package, group: 'operations' },
  { id: 'hr', label: 'Staff', path: '/hr/employees', module: 'hr', icon: UsersRound, group: 'operations' },
  { id: 'calculator', label: 'Calculator', path: '/calculator', module: 'calculator', icon: Calculator, group: 'operations' },

  { id: 'payments', label: 'Payments', path: '/accounts/payments', module: 'accounts', icon: Wallet, group: 'finance' },
  { id: 'expenses', label: 'Expenses', path: '/accounts/expenses', module: 'accounts', icon: Receipt, group: 'finance' },
  { id: 'vendors', label: 'Vendors', path: '/accounts/vendors', module: 'vendors', icon: CreditCard, group: 'finance' },
  { id: 'reports', label: 'Reports', path: '/reports', module: 'reports', icon: BarChart3, group: 'finance' },

  { id: 'tasks', label: 'Tasks', path: '/tasks', module: 'tasks', icon: ListTodo, group: 'comms' },
  { id: 'broadcasts', label: 'Broadcasts', path: '/broadcasts', module: 'broadcasts', icon: Megaphone, group: 'comms' },

  { id: 'settings', label: 'Settings', path: '/settings', module: 'settings', icon: Settings, group: 'system' },
];
