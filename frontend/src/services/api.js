import { gasRequest, withToken } from './gasClient';
import { tokenStorage } from './tokenStorage';
import { tasksAPI, broadcastsAPI } from './opsFallback';
import { appendOrderToInvoicePayload, mergeInvoicePayload } from '@/utils/invoiceOrders';
import { notifyDataChanged } from '@/utils/crossTabSync';

export { tasksAPI, broadcastsAPI };

// Pings other same-browser tabs (e.g. an Orders list open alongside an Order
// Booking window) that `topic` changed, right after a write succeeds — no
// extra API/Supabase calls, just a same-origin broadcast of what already happened.
const syncing = (topic) => (promise) => promise.then((res) => { notifyDataChanged(topic); return res; });

export const authAPI = {
  login: (credentials) => gasRequest('POST', '/auth/login', { data: credentials }),
  logout: () => gasRequest('POST', '/auth/logout', withToken()),
  getCurrentUser: () => gasRequest('GET', '/auth/me', withToken()),
};

export const dashboardAPI = {
  bootstrap: (params) => gasRequest('GET', '/dashboard/bootstrap', withToken({ params })),
  getStats: (params) => gasRequest('GET', '/dashboard/stats', withToken({ params })),
  getCharts: (params) => gasRequest('GET', '/dashboard/charts', withToken({ params })),
  getRecentOrders: (params) => gasRequest('GET', '/dashboard/recent-orders', withToken({ params })),
};

export const ordersAPI = {
  sync: (since) => gasRequest('GET', '/orders/sync', withToken({ params: { since } })),
  getRevision: () => gasRequest('GET', '/orders/revision', withToken()),
  getAll: (params) => gasRequest('GET', '/orders', withToken({ params })),
  getById: (id) => gasRequest('GET', `/orders/${id}`, withToken()),
  create: (data) => syncing('orders')(gasRequest('POST', '/orders', withToken({ data }))),
  update: (id, data) => syncing('orders')(gasRequest('PUT', `/orders/${id}`, withToken({ data }))),
  delete: (id) => syncing('orders')(gasRequest('DELETE', `/orders/${id}`, withToken())),
  duplicate: (id) => syncing('orders')(gasRequest('POST', `/orders/${id}/duplicate`, withToken())),
  updateStatus: (id, status) => syncing('orders')(gasRequest('PATCH', `/orders/${id}/status`, withToken({ data: { status } }))),
  deliver: (id) => syncing('orders')(gasRequest('POST', `/orders/${id}/deliver`, withToken({ data: {} }))),
  restoreAutoDeliveries: () => syncing('orders')(gasRequest('POST', '/orders/restore-auto-deliveries', withToken({ data: {} }))),
  pay: (id, data) => syncing('orders')(gasRequest('POST', `/orders/${id}/payment`, withToken({ data }))),
  createInvoice: (id) => syncing('orders')(gasRequest('POST', `/orders/${id}/invoice`, withToken({ data: {} }))),
  addToInvoice: (id, invoiceId) => syncing('orders')(invoicesAPI.addOrder(invoiceId, { orderId: id })),
};

export const customersAPI = {
  getAll: (params) => gasRequest('GET', '/customers', withToken({ params })),
  getById: (id) => gasRequest('GET', `/customers/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/customers', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/customers/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/customers/${id}`, withToken()),
  getLedger: (id) => gasRequest('GET', `/customers/${id}/ledger`, withToken()),
  recordPayment: (id, data) => gasRequest('POST', `/customers/${id}/payment`, withToken({ data })),
  allocate: (id, data) => gasRequest('POST', `/customers/${id}/allocate`, withToken({ data })),
  block: (id, data) => gasRequest('POST', `/customers/${id}/block`, withToken({ data })),
  unblock: (id) => gasRequest('POST', `/customers/${id}/unblock`, withToken()),
  updateStage: (id, stage) => gasRequest('PUT', `/customers/${id}/stage`, withToken({ data: { stage } })),
  setCrm: (id, data) => gasRequest('PUT', `/customers/${id}/crm`, withToken({ data })),
  getNotes: (id) => gasRequest('GET', `/customers/${id}/notes`, withToken()),
  addNote: (id, data) => gasRequest('POST', `/customers/${id}/notes`, withToken({ data })),
  deleteNote: (id, noteId) => gasRequest('DELETE', `/customers/${id}/notes/${noteId}`, withToken()),
};

export const employeesAPI = {
  getAll: (params) => gasRequest('GET', '/employees', withToken({ params })),
  getById: (id) => gasRequest('GET', `/employees/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/employees', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/employees/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/employees/${id}`, withToken()),
};

export const productsAPI = {
  getInventory: () => gasRequest('GET', '/products/inventory', withToken()).catch((error) => {
    if (error?.response?.status !== 404) throw error;
    return productsAPI.getAll();
  }),
  getAll: (params) => gasRequest('GET', '/products', withToken({ params })),
  getById: (id) => gasRequest('GET', `/products/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/products', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/products/${id}`, withToken({ data })),
  updateVariations: (id, variations) => gasRequest('PUT', `/products/${id}/variations`, withToken({ data: { variations } })),
  delete: (id) => gasRequest('DELETE', `/products/${id}`, withToken()),
  publishWebsite: () => gasRequest('POST', '/products/publish-website', withToken({ data: {} })),
};

export const designersAPI = {
  getAll: (params) => gasRequest('GET', '/designers', withToken({ params })),
  getById: (id) => gasRequest('GET', `/designers/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/designers', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/designers/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/designers/${id}`, withToken()),
  getWorkload: (id) => gasRequest('GET', `/designers/${id}/workload`, withToken()),
};

export const filesAPI = {
  upload: (formData) => gasRequest('POST', '/files/upload', withToken({ data: Object.fromEntries(formData.entries()) })),
  delete: (fileId) => gasRequest('DELETE', `/files/${fileId}`, withToken()),
  getDownloadUrl: (fileId) => gasRequest('GET', `/files/${fileId}/download-url`, withToken()),
};

const isMissingRoute = (err) => {
  const status = Number(err?.response?.status || 0);
  const msg = String(err?.response?.data?.message || err?.message || '');
  return status === 404 || /not found/i.test(msg);
};

export const invoicesAPI = {
  getAll: (params) => gasRequest('GET', '/invoices', withToken({ params })),
  getById: (id) => gasRequest('GET', `/invoices/${id}`, withToken()),
  getByToken: (token) => gasRequest('GET', `/public/invoice/${token}`),
  create: (data) => gasRequest('POST', '/invoices', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/invoices/${id}`, withToken({ data })),
  pay: (id, data) => gasRequest('POST', `/invoices/${id}/payment`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/invoices/${id}`, withToken()),
  addOrder: async (id, data = {}) => {
    try {
      return await gasRequest('POST', `/invoices/${id}/add-order`, withToken({ data }));
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      const [invRes, ordRes] = await Promise.all([
        gasRequest('GET', `/invoices/${id}`, withToken()),
        gasRequest('GET', `/orders/${data.orderId || data.order_id || data.id}`, withToken()),
      ]);
      const payload = appendOrderToInvoicePayload(invRes.data || {}, ordRes.data || {});
      return gasRequest('PUT', `/invoices/${id}`, withToken({ data: payload }));
    }
  },
  combine: async (data = {}) => {
    try {
      return await gasRequest('POST', '/invoices/combine', withToken({ data }));
    } catch (err) {
      if (!isMissingRoute(err)) throw err;
      const ids = Array.isArray(data.invoiceIds) ? data.invoiceIds : [];
      if (ids.length < 2) throw err;
      const loaded = [];
      for (const iid of ids) {
        const res = await gasRequest('GET', `/invoices/${iid}`, withToken());
        if (res.data) loaded.push(res.data);
      }
      const target = loaded[0];
      const payload = mergeInvoicePayload(target, loaded.slice(1));
      const saved = await gasRequest('PUT', `/invoices/${target.id}`, withToken({ data: payload }));
      for (const extra of loaded.slice(1)) {
        try { await gasRequest('DELETE', `/invoices/${extra.id}`, withToken()); } catch { /* keep going */ }
      }
      return saved;
    }
  },
};

export const expensesAPI = {
  getAll: (params) => gasRequest('GET', '/expenses', withToken({ params })),
  create: (data) => gasRequest('POST', '/expenses', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/expenses/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/expenses/${id}`, withToken()),
  approve: (id, data) => gasRequest('POST', `/expenses/${id}/approve`, withToken({ data: data || {} })),
};

export const settingsAPI = {
  get: () => gasRequest('GET', '/settings', withToken()),
  update: (data) => gasRequest('PUT', '/settings', withToken({ data })),
};

export const posRegisterAPI = {
  get: () => gasRequest('GET', '/pos/register', withToken()),
  open: (data) => gasRequest('POST', '/pos/register/open', withToken({ data })),
  close: (data) => gasRequest('POST', '/pos/register/close', withToken({ data })),
  xReport: () => gasRequest('GET', '/pos/register/x-report', withToken()),
  cashIn: (data) => gasRequest('POST', '/pos/register/cash-in', withToken({ data })),
  cashOut: (data) => gasRequest('POST', '/pos/register/cash-out', withToken({ data })),
};

export const vendorsAPI = {
  getPayables: (id) => gasRequest('GET', `/vendors/${encodeURIComponent(id)}/payables`, withToken()),
  pay: (id, data) => gasRequest('POST', `/vendors/${encodeURIComponent(id)}/pay`, withToken({ data })),
  getAll: (params) => gasRequest('GET', '/vendors', withToken({ params })),
  getById: (id) => gasRequest('GET', `/vendors/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/vendors', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/vendors/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/vendors/${id}`, withToken()),
};

export const purchasesAPI = {
  getAll: (params) => gasRequest('GET', '/purchases', withToken({ params })),
  getById: (id) => gasRequest('GET', `/purchases/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/purchases', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/purchases/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/purchases/${id}`, withToken()),
  /** Atomic vendor bill payment: updates PO + Payments outflow + Expenses audit */
  pay: (id, data) => gasRequest('POST', `/purchases/${id}/pay`, withToken({ data })),
};

export const reportsAPI = {
  getAll: (params) => gasRequest('GET', '/reports', withToken({ params })),
};

export const paymentsAPI = {
  getAll: (params) => gasRequest('GET', '/payments', withToken({ params })),
  create: (data) => gasRequest('POST', '/payments', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/payments/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/payments/${id}`, withToken()),
};

export const countersAPI = {
  getAll: () => gasRequest('GET', '/counters', withToken()),
  create: (data) => gasRequest('POST', '/counters', withToken({ data })),
};

export const tokensAPI = {
  getMeta: () => gasRequest('GET', '/tokens/meta', withToken()),
  getAll: (params) => gasRequest('GET', '/tokens', withToken({ params })),
  create: (data) => gasRequest('POST', '/tokens', withToken({ data })),
  getById: (id) => gasRequest('GET', `/tokens/${id}`, withToken()),
  call: (id) => gasRequest('POST', `/tokens/${id}/call`, withToken()),
  callNext: (data) => gasRequest('POST', '/tokens/call-next', withToken({ data: data || {} })),
  complete: (id) => gasRequest('POST', `/tokens/${id}/complete`, withToken()),
  skip: (id) => gasRequest('POST', `/tokens/${id}/skip`, withToken()),
  progress: (id) => gasRequest('POST', `/tokens/${id}/progress`, withToken()),
  cancel: (id) => gasRequest('POST', `/tokens/${id}/cancel`, withToken()),
  linkOrder: (id, data) => gasRequest('POST', `/tokens/${id}/link-order`, withToken({ data })),
};

export const quotationsAPI = {
  getAll: (params) => gasRequest('GET', '/quotations', withToken({ params })),
  getById: (id) => gasRequest('GET', `/quotations/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/quotations', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/quotations/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/quotations/${id}`, withToken()),
};

/** Users CRUD — login reads the same users table. */
export const usersAPI = {
  getAll: (params) => gasRequest('GET', '/users', withToken({ params })),
  getById: (id) => gasRequest('GET', `/users/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/users', withToken({ data })),
  update: (id, data) => gasRequest('PUT', `/users/${id}`, withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/users/${id}`, withToken()),
};

export const notificationsAPI = {
  sendEmail: (data) => gasRequest('POST', '/notifications/email', withToken({ data })),
  test: (data) => gasRequest('POST', '/notifications/test', withToken({ data })),
  getReminderStatus: () => gasRequest('GET', '/notifications/reminders/status', withToken()),
  runDailyReminders: () => gasRequest('POST', '/notifications/reminders/run', withToken({ data: {} })),
  installReminderTrigger: () => gasRequest('POST', '/notifications/reminders/trigger/install', withToken({ data: {} })),
  removeReminderTrigger: () => gasRequest('POST', '/notifications/reminders/trigger/remove', withToken({ data: {} })),
};

export const trackPublic = (id) =>
  gasRequest('GET', `/public/track/${encodeURIComponent(String(id || '').trim())}`);

export const trackDeliverPublic = (id) =>
  gasRequest('POST', `/public/track/${encodeURIComponent(String(id || '').trim())}/deliver`, withToken({ data: {} }));

export const verifyPublic = (id) =>
  gasRequest('GET', `/public/verify/${encodeURIComponent(String(id || '').trim())}`);

export const portalAPI = {
  login: (data) => gasRequest('POST', '/public/customer/login', { data }),
  register: (data) => gasRequest('POST', '/public/customer/register', { data }),
  me: (token, customerId) => gasRequest('GET', '/public/customer/me', { params: { token, c: customerId || '' } }),
};

export const verifyEmployeePublic = (code) =>
  gasRequest('GET', `/public/employee/${encodeURIComponent(String(code || '').trim())}`);

export const debugAPI = {
  schema: () => gasRequest('GET', '/debug/schema', withToken()),
  prepare: () => gasRequest('POST', '/debug/prepare', withToken()),
};

export default {
  authAPI,
  dashboardAPI,
  ordersAPI,
  customersAPI,
  employeesAPI,
  tasksAPI,
  broadcastsAPI,
  productsAPI,
  designersAPI,
  filesAPI,
  invoicesAPI,
  expensesAPI,
  settingsAPI,
  vendorsAPI,
  purchasesAPI,
  reportsAPI,
  paymentsAPI,
  countersAPI,
  tokensAPI,
  quotationsAPI,
  usersAPI,
  posRegisterAPI,
  notificationsAPI,
  trackPublic,
  trackDeliverPublic,
  verifyEmployeePublic,
  portalAPI,
};
