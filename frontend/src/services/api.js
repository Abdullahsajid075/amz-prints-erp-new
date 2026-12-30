import { downloadFile, gasRequest, withToken } from './gasClient';
import { tokenStorage } from './tokenStorage';
import { tasksAPI, broadcastsAPI } from './opsFallback';
import { appendOrderToInvoicePayload } from '@/utils/invoiceOrders';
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
  readStaffLink: (token) => gasRequest('POST', '/public/staff-link', { data: { token } }),
  forgotPassword: (email) => gasRequest('POST', '/public/forgot-password', { data: { email } }),
  acceptStaffLink: (token, password) => gasRequest('POST', '/public/staff-link/accept', { data: { token, password } }),
};

/** The agreement letter employees sign before their access starts. */
export const agreementsAPI = {
  getAll: () => gasRequest('GET', '/agreements', withToken()),
  signed: (employeeId) => gasRequest('GET', `/agreements/${employeeId}`, withToken()),
  send: (employeeId) => gasRequest('POST', `/agreements/${employeeId}/send`, withToken()),
  letter: () => gasRequest('GET', '/agreements/letter', withToken()),
  saveLetter: (text) => gasRequest('PUT', '/agreements/letter', withToken({ data: { text } })),
  open: (token) => gasRequest('POST', '/public/agreement', { data: { token } }),
  sign: (data) => gasRequest('POST', '/public/agreement/sign', { data }),
};

export const assistantAPI = {
  status: () => gasRequest('GET', '/assistant/status', withToken()),
  chat: (data) => gasRequest('POST', '/assistant/chat', withToken({ data })),
  lessons: () => gasRequest('GET', '/assistant/lessons', withToken()),
  changeLessons: (data) => gasRequest('POST', '/assistant/lessons', withToken({ data })),
};

export const companyAPI = {
  worth: () => gasRequest('GET', '/company-worth', withToken()),
};

export const companyAssetsAPI = {
  list: () => gasRequest('GET', '/company-assets', withToken()),
  create: (data) => gasRequest('POST', '/company-assets', withToken({ data })),
  slip: (id) => gasRequest('GET', '/company-assets/' + encodeURIComponent(id) + '/slip', withToken()),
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
  approveJob: (id, productId, approved) => syncing('orders')(gasRequest('PATCH', `/orders/${id}/job-approval`, withToken({ data: { productId, approved } }))),
  deliver: (id) => syncing('orders')(gasRequest('POST', `/orders/${id}/deliver`, withToken({ data: {} }))),
  restoreAutoDeliveries: () => syncing('orders')(gasRequest('POST', '/orders/restore-auto-deliveries', withToken({ data: {} }))),
  pay: (id, data) => syncing('orders')(gasRequest('POST', `/orders/${id}/payment`, withToken({ data }))),
  clearDeletedPosPayment: (id) => syncing('orders')(gasRequest('POST', `/orders/${id}/clear-deleted-pos-payment`, withToken({ data: {} }))),
  createInvoice: (id) => syncing('orders')(gasRequest('POST', `/orders/${id}/invoice`, withToken({ data: {} }))),
  addToInvoice: (id, invoiceId) => syncing('orders')(invoicesAPI.addOrder(invoiceId, { orderId: id })),
};

/** Printing Lab: open orders by the person who has them. */
export const labAPI = {
  getAll: () => gasRequest('GET', '/lab', withToken()),
  counts: () => gasRequest('GET', '/lab/counts', withToken()),
  people: () => gasRequest('GET', '/lab/people', withToken()),
  assign: (data) => syncing('orders')(gasRequest('POST', '/lab/assign', withToken({ data }))),
  setWork: (id, status) => gasRequest('POST', `/lab/${encodeURIComponent(id)}/work`, withToken({ data: { status } })),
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
  refund: (id, data) => gasRequest('POST', `/customers/${id}/refund`, withToken({ data })),
  block: (id, data) => gasRequest('POST', `/customers/${id}/block`, withToken({ data })),
  unblock: (id) => gasRequest('POST', `/customers/${id}/unblock`, withToken()),
  setPortalPassword: (id, password) => gasRequest('POST', `/customers/${id}/portal-password`, withToken({ data: { password } })),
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
  setActive: (id, active) => gasRequest('PUT', `/employees/${id}/active`, withToken({ data: { active } })),
  delete: (id) => gasRequest('DELETE', `/employees/${id}`, withToken()),
};

export const productsAPI = {
  getInventory: () => gasRequest('GET', '/products/inventory', withToken()).catch((error) => {
    if (error?.response?.status !== 404) throw error;
    return productsAPI.getAll();
  }),
  getAll: (params) => gasRequest('GET', '/products', withToken({ params })),
  /** Names, prices and stock for form pickers. Never save these rows back: photos are left out. */
  getForPicker: () => gasRequest('GET', '/products', withToken({ params: { photos: 0 } })),
  getById: (id) => gasRequest('GET', `/products/${id}`, withToken()),
  create: (data) => gasRequest('POST', '/products', withToken({ data })),
  // A new name is written on its orders too, so open order lists load again.
  update: (id, data) => syncing('orders')(gasRequest('PUT', `/products/${id}`, withToken({ data }))),
  updateVariations: (id, optionGroups) => gasRequest('PUT', `/products/${encodeURIComponent(id)}/variations`, withToken({ data: { optionGroups } })),
  delete: (id) => gasRequest('DELETE', `/products/${id}`, withToken()),
  /** Purchase prices from received purchases, only for products that have none. */
  fillPurchasePrices: () => gasRequest('POST', '/products/fill-purchase-prices', withToken({ data: {} })),
  /** { tooLow }: whether this price leaves no profit. The cost itself is not sent. */
  checkPrice: (productId, price) => gasRequest('POST', '/products/price-check', withToken({ data: { productId, price } })),
  publishWebsite: () => gasRequest('POST', '/products/publish-website', withToken({ data: {} })),
};

/** Pack size and rates of the papers used in custom jobs, by product id. */
export const jobMaterialsAPI = {
  getAll: () => gasRequest('GET', '/job-materials', withToken()),
  save: (id, data) => gasRequest('PUT', `/job-materials/${encodeURIComponent(id)}`, withToken({ data })),
};

/** Print jobs saved for next time. Every change answers with the new list. */
export const jobTemplatesAPI = {
  getAll: () => gasRequest('GET', '/job-templates', withToken()),
  save: (data) => gasRequest('POST', '/job-templates', withToken({ data })),
  delete: (id) => gasRequest('DELETE', `/job-templates/${encodeURIComponent(id)}`, withToken()),
};

/** The Cost Calculator's rates, the same for everyone. Empty until an admin has saved them. */
/** Material, printing and finishing rates of the calculated products. Admins only. */
export const costRatesAPI = {
  getAll: () => gasRequest('GET', '/cost-rates', withToken()),
  save: (kind, id, data) => (id
    ? gasRequest('PUT', `/cost-rates/${kind}/${encodeURIComponent(id)}`, withToken({ data }))
    : gasRequest('POST', `/cost-rates/${kind}`, withToken({ data }))),
};

export const calculatorRatesAPI = {
  get: () => gasRequest('GET', '/calculator-rates', withToken()),
  save: (data) => gasRequest('PUT', '/calculator-rates', withToken({ data })),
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
  correctPaid: (id, data) => syncing('orders')(gasRequest('POST', `/invoices/${id}/correct-paid`, withToken({ data }))),
  clearDuplicate: (id, duplicateId) => syncing('orders')(gasRequest('POST', `/invoices/${id}/clear-duplicate`, withToken({ data: { duplicateId } }))),
  cancel: (id) => syncing('orders')(gasRequest('POST', `/invoices/${id}/cancel`, withToken())),
  deleteChecked: (id, adminPassword) => syncing('orders')(gasRequest('POST', `/invoices/${id}/delete-checked`, withToken({ data: { adminPassword } }))),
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
  combine: (data = {}) => gasRequest('POST', '/invoices/combine', withToken({ data })),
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

export const backupsAPI = {
  get: () => gasRequest('GET', '/backups', withToken()),
  run: () => gasRequest('POST', '/backups', withToken({ data: {} })),
  download: (name) => downloadFile('/backups/file', name),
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
  getStatement: (id) => gasRequest('GET', `/vendors/${encodeURIComponent(id)}/statement`, withToken()),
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
  cancel: (id, reason) => syncing('orders')(gasRequest('POST', `/payments/${id}/cancel`, withToken({ data: { reason } }))),
  getMismatches: () => gasRequest('GET', '/payments/mismatches', withToken()),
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
  /** Emails the access request again, or a link for a new password. */
  sendLink: (id) => gasRequest('POST', `/users/${id}/link`, withToken()),
};

export const notificationsAPI = {
  sendEmail: (data) => gasRequest('POST', '/notifications/email', withToken({ data })),
  test: (data) => gasRequest('POST', '/notifications/test', withToken({ data })),
  getEmailStatus: () => gasRequest('GET', '/notifications/email-status', withToken()),
  getReminderStatus: () => gasRequest('GET', '/notifications/reminders/status', withToken()),
  runDailyReminders: () => gasRequest('POST', '/notifications/reminders/run', withToken({ data: {} })),
  installReminderTrigger: () => gasRequest('POST', '/notifications/reminders/trigger/install', withToken({ data: {} })),
  removeReminderTrigger: () => gasRequest('POST', '/notifications/reminders/trigger/remove', withToken({ data: {} })),
};

export const trackPublic = (id) =>
  gasRequest('GET', `/public/track/${encodeURIComponent(String(id || '').trim())}`);

export const trackDeliverPublic = (id) =>
  gasRequest('POST', `/public/track/${encodeURIComponent(String(id || '').trim())}/deliver`, withToken({ data: {} }));

/** The purchase order a vendor opens from the link or the QR, without signing in. */
export const getPublicPurchase = (shareToken) =>
  gasRequest('GET', `/public/purchase/${encodeURIComponent(String(shareToken || '').trim())}`);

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
  quotationsAPI,
  usersAPI,
  posRegisterAPI,
  notificationsAPI,
  trackPublic,
  trackDeliverPublic,
  verifyEmployeePublic,
  portalAPI,
};
