/** Canonical AMZ Prints ERP operator manual — used on-screen, print, and download. */

export const GUIDE_VERSION = '2.6';
export const GUIDE_EFFECTIVE = 'September 2026';

export const GUIDE_SECTIONS = [
  {
    id: 'overview',
    title: '1. System overview',
    audience: 'All staff',
    body: [
      'AMZ Prints ERP is the operational system of record for Amazon Printings (PVT) Ltd. It covers the full commercial cycle: enquiry → quotation → token / POS / order → production → invoice → collection, plus purchasing, HR, inventory, and reporting.',
      'After sign-in, the orange Apps dashboard is full screen: every module as an icon, with the original operations dashboard (KPIs, pipeline, charts, recent orders) on the same page below. Open orders, acknowledgments, and CRM show counts on the home icons. The sidebar uses the same orange and stays hidden until the arrow is clicked. Module features stay the same.',
      'Live data is stored in the company database (not Google Sheets). Sheets remain a read-only historical backup. Do not treat the old sheet as the current balance.',
      'Each login is limited to the modules assigned by Admin. If a menu item is missing, request access in Settings → Users rather than sharing another person’s password.',
    ],
  },
  {
    id: 'access',
    title: '2. Access, roles & security',
    audience: 'Admin / all staff',
    body: [
      'Staff sign in with the email saved for them in HR and the password they chose from the email link. Admins sign in with a username and password. A sign-in lasts 7 days.',
      'Recommended roles: Super Admin / Admin (full control), Manager (operations + reports), Sales (quotations, orders, customers, CRM), Designer (assigned jobs), Production (status updates), Accounts (invoices, payments, purchases, expenses), Cashier (POS, tokens, payments).',
      'Never reuse the admin password. Disable leavers immediately (status Inactive). Customer blocking is available on the customer record; only Admin can unblock.',
      'Public pages (order tracking, employee ID verify) do not require staff login. Do not publish internal URLs on social media.',
    ],
  },
  {
    id: 'dashboard',
    title: '3. Command dashboard',
    audience: 'Managers',
    body: [
      'For admins, the Dashboard covers the current calendar month: it starts again on the 1st. For other staff the financial summary covers the last seven days and the order counts cover all dates. Accounts has the same financial summary with period filters and transaction details.',
      'The financial summary shows Sale, Expenses, Receivable, Net Position and Payable. Net Position is Sale minus Expenses minus Receivable.',
      'Needs attention lists ready jobs, overdue deliveries, and unpaid order balances. Jump search finds an order, tracking number, or customer from recent work.',
      'Monthly sales shows the last six calendar months. If a chart is empty, confirm that orders have valid YYYY-MM-DD dates.',
    ],
  },
  {
    id: 'pos',
    title: '5. Point of sale',
    audience: 'Cashier',
    body: [
      'POS is for same-day / over-the-counter sales. Select products, quantities, and a payment method. Walk-in is the default customer when no phone is entered.',
      'A POS ticket posts an order (doc type POS) and typically a paid invoice. Cash must match the Payments module (inflow).',
      'POS is for same-day / over-the-counter sales. Menu → POS opens a dedicated till window. Open the cash register (opening float) before the first sale; close with a Z-report (counted cash vs expected). Statement and Z-reports live under Accounts.',
    ],
  },
  {
    id: 'quotations',
    title: '6. Quotations',
    audience: 'Sales',
    body: [
      'Create a quotation for jobs that are not yet confirmed. Line items should match the product catalogue rates unless a written discount is approved.',
      'A quotation takes print jobs just as an order does. The customer sees only the note, size, quantity and rate; the products, services and our cost stay with staff. No stock is used by a quotation.',
      'For work that comes often, fill in the print job once and press Save this job for next time. On the next order or quotation press Use a saved job and type the quantity.',
      'Share the quotation with the customer. When accepted, press Make order — do not re-key products. The order keeps the same prices and a quotation reference for audit.',
      'Expired or rejected quotations stay in the list for history; they do not affect receivables.',
    ],
  },
  {
    id: 'orders',
    title: '7. Orders & production pipeline',
    audience: 'Sales / design / production',
    body: [
      'An order is the job card. Required: customer (or walk-in), products, totals, delivery date when Settings require it.',
      'Advance payment reduces the order balance. Remaining balance is what the customer still owes on that job until it is covered by an invoice payment or customer credit.',
      'Status flow (typical): Order Received → Designing / Proof → Printing → Ready for Delivery → Delivered. Cancelled jobs drop out of receivables.',
      'Assign a designer when artwork is needed. Update status as work moves — dashboard pipeline and WhatsApp templates depend on the current status.',
      'Tracking number can be sent to the customer. Delivery slips are visiting card size, 10 on one A4 page: open one from the order, or use Delivery slips on the Orders page to print several together.',
    ],
  },
  {
    id: 'invoices',
    title: '8. Invoicing',
    audience: 'Accounts / sales',
    body: [
      'Invoices are the commercial document for AR. One invoice may cover one or more orders (order IDs are stored on the invoice).',
      'Previous balance on an invoice is the customer’s already-open AR at billing time. Total due = invoice total + previous balance − paid.',
      'Record collections against the invoice (not only as a loose note). Partial payments set status to Partial; full settlement sets Paid.',
      'If an order is cancelled, you cannot create an invoice for it. Any invoice that only covered that order is cancelled automatically. What the customer paid becomes their credit: use it on the next order, or give it back in Payments under Customers with credit. If the invoice listed several orders, only the cancelled order is removed; remaining orders stay billed.',
      'Items sold directly on an invoice, without an order, leave stock when the invoice is saved. Cancel invoice (admin) puts them back. Items of an order leave stock when the order is delivered.',
      'Print or share the branded PDF/HTML invoice. Logo, stamp, signature, tax, and terms come from Settings → Company / Invoice.',
      'Do not create a second invoice for the same order unless Admin is splitting or correcting a voided document.',
    ],
  },
  {
    id: 'receivables',
    title: '9. Customer balances (source of truth)',
    audience: 'Accounts',
    body: [
      'Customer Outstanding is calculated as: unpaid invoice dues + balances on orders that are not yet on an invoice − customer credit. If the older order-balance total is higher (legacy jobs), the system keeps the higher figure so nothing disappears after the database cutover.',
      'Credit balance is money received with no open invoice (overpayment or advance without a bill). It reduces outstanding and should be applied to the next invoice.',
      'Customers and the ledger show each customer’s outstanding balance. Dashboard Receivable shows the balance attributed to sales in the period it covers: this month for admins, the last seven days for other staff.',
      'Send a WhatsApp balance request from the customer card. Always confirm the amount on screen before sending.',
      'Blocked customers cannot receive new orders until Admin unblocks them with a reason on file.',
    ],
  },
  {
    id: 'payments',
    title: '10. Payments (cash book)',
    audience: 'Cashier / accounts',
    body: [
      'Payments is the cash book: Inflow (customer collections, POS, other income) and Outflow (vendor payments, some cash expenses).',
      'Use Payments to reconcile cash in and cash out. Dashboard Net Position uses Sale, Expenses and Receivable for this month (admins) or the last seven days (other staff).',
      'Every collection should have method (Cash, Bank, Card, etc.), date, party, and a reference (invoice / order / PO).',
      'Vendor PO payments are posted from Purchases → Pay; they appear here as outflows and reduce the PO outstanding.',
    ],
  },
  {
    id: 'customers',
    title: '11. Customers & CRM',
    audience: 'Sales',
    body: [
      'Customers hold identity, contacts, notification flags, block status, credit, and outstanding. Phone is the duplicate key — the same number updates the existing record.',
      'CRM stages (Lead → … → Won/Lost) are configured in Settings → Modules. Move cards on the CRM board; notes are timestamped.',
      'Notification toggles control whether WhatsApp / email templates fire for that customer.',
      'Walk-in is a system customer for POS. Do not block or delete it.',
    ],
  },
  {
    id: 'warehouse',
    title: '12. Products, inventory & costing',
    audience: 'Warehouse / sales',
    body: [
      'Products store rates, sale price, category, photos, and “show on website”. Keep names consistent with what appears on quotations and the public catalogue.',
      'Website catalog rule: Show on website Off hides the product on amzprints.com. On requires an HD photo and a description. Incomplete items stay hidden. Off is never auto-published.',
      'Inventory lists only products that have Track inventory on. Services have no quantity and never appear in inventory. Each product has its own Track inventory switch — if it is off, sales continue without stock.',
      'On-hand quantity normally changes only when a purchase is Received, a POS sale completes, or a job is delivered. To correct stock by hand, turn on Inventory Mode in Product settings (or Settings → Products). The dashboard shows an Inventory Mode tag with a live countdown of days, hours, minutes, and seconds. When the timer ends, manual stock edits lock again.',
      'POS opens as a dedicated till window (not an ERP tab). Register, slip QRs, and service cards live in POS settings. Statement stays under Accounts.',
      'Printing Cost Calculator is a planning tool for media, size, and quantity. Transfer the result into a quotation/order; the calculator itself does not post stock or AR.',
    ],
  },
  {
    id: 'purchases',
    title: '13. Purchases & vendors',
    audience: 'Accounts / procurement',
    body: [
      'Vendors are suppliers. What you owe a vendor is the unpaid part of their bills. A bill exists only once its order is received.',
      'Create a purchase order first. Its items show in Inventory under Upcoming items. Pick catalog products, or use “Service / other” for lamination, die cutting and the like, which are not counted in stock. An order can be edited until it is closed in one of two ways: Received or Cancelled.',
      'Received asks what really came and at what rate, then makes the bill for that amount, adds the goods to stock and puts the bill on the vendor’s statement. Correct bill and Cancel bill are in its menu.',
      'Paste a screenshot (Ctrl+V) or choose a photo for each item. “Open purchase order” shows the PO in the invoice design for print or PDF. The WhatsApp message to the vendor lists quantities and the expected arrival, and carries a link to the same page with the pictures. The QR on the PO opens that page, so anyone can check it is genuine.',
      'Pay one bill from Purchases, or several at once from Vendors. An advance can be paid on an order that is still to come. The vendor statement works like a bank statement: bills add to the balance, payments take it down. It can be filtered by date and printed.',
      'For things you buy yourself in the market, use Market bill. It needs no purchase order, and no vendor when it is paid in full.',
      'Link a PO to a customer order when the purchase is job-specific (outsourced print, special material).',
    ],
  },
  {
    id: 'expenses',
    title: '14. Expenses',
    audience: 'Accounts / admin',
    body: [
      'Log operating expenses (rent, utilities, courier, petty cash) with category, amount, and payee.',
      'Unapproved expenses do not hit dashboard P&L. Approvers should review daily. Rejected items stay out of totals.',
      'Do not duplicate a vendor PO payment as an expense unless it is a true overhead not on a PO.',
    ],
  },
  {
    id: 'hr',
    title: '15. Employees & designers',
    audience: 'Admin / HR',
    body: [
      'HR → Employees is the staff master: code, CNIC, role, salary, photo, validity dates (used on public ID verify).',
      'HR → ERP access has two steps. A new employee with an email gets the agreement letter by email and signs it online. After that they receive their access by email and choose their own password. A user stays inactive until they accept that email. An admin chooses what they can open, before or after signing, and can deactivate or activate the user or the employee at any time; an inactive employee cannot sign in. Whoever forgets the password uses Forgot password on the sign-in page. People in the Designing department are offered as designers on a new order.',
      'Do not store government ID scans in notes fields. Photo should be a small compressed image.',
    ],
  },
  {
    id: 'reports',
    title: '16. Reports & audit',
    audience: 'Management',
    body: [
      'Reports include P&L, sales, POS statement, purchases, expenses, payments, order detail, top customers/products, and assets.',
      'Export CSV or print for accountants. Date filters are inclusive (from/to).',
      'P&L uses order revenue minus approved expenses (and purchase totals where shown). Receivables in reports show outstanding customer balances.',
    ],
  },
  {
    id: 'settings',
    title: '17. Settings (control panel)',
    audience: 'Admin',
    body: [
      'Company: legal name, address, tax id, logo (PNG with transparency), stamp, signature. These print on invoices and this guidebook cover.',
      'Invoice: prefix, tax %, terms, template, QR / stamp / signature toggles.',
      'Theme: primary / secondary / accent used across the ERP chrome.',
      'Modules: order prefix, customer codes, credit limit, CRM stages, product categories, payment methods, HR attendance.',
      'Users: admin logins, and older logins that are not connected to an employee. Employees get their access in HR → ERP access.',
      'Notifications: WhatsApp / email templates and daily reminder hour. Invoice WhatsApp and customer ledger WhatsApp open the official app with a filled message — staff must tap Send. Allow popups if the chat does not open.',
      'System: currency (PKR), date format. Guide Book (this document) plus house rules you type below are stored with settings.',
    ],
  },
  {
    id: 'sop',
    title: '18. Daily operating procedures',
    audience: 'All shifts',
    body: [
      'Opening: login, check dashboard Needs attention, confirm cash float vs yesterday’s POS statement.',
      'During shift: never skip customer phone when the job is credit. Confirm delivery date. Take advance on large jobs. Update status when a stage actually finishes.',
      'Collections: receive money → post payment to invoice/customer → print receipt if requested → WhatsApp confirmation optional.',
      'Closing: no Ready jobs left unannounced, expenses submitted for approval, POS statement saved, logout.',
    ],
  },
  {
    id: 'controls',
    title: '19. Internal controls & exceptions',
    audience: 'Admin / accounts',
    body: [
      'Segregation: the person who creates a PO should not be the only approver of its payment when amounts are material.',
      'Voids and deletes: prefer Cancel + note. Deleting historical invoices/orders is an Admin-only exception.',
      'Discounts above policy require Manager/Admin mention in order remarks.',
      'If a balance looks wrong: open Customer → Ledger, compare invoices, uninvoiced orders, payments, and credit. Fix the source document; do not type a balancing figure into Settings.',
    ],
  },
  {
    id: 'tasks',
    title: '20. Printing Lab and internal tasks',
    audience: 'Managers / all staff',
    body: [
      'Printing Lab has two screens. Custom Printing Jobs shows each person the orders given to them; Your Tasks shows their own tasks. Neither shows prices.',
      'Only an admin gives an order to someone. An order an admin books without choosing a person waits with the admins under Not given. An order that other staff book stays with them until an admin moves it.',
      'On a job: Start work, change the stage up to Ready for Delivery, mark the customer approval, then My work is done. The admin sees it under Work done and gives it to the next person, for example from the designer to printing. Delivery and cancelling stay on Orders.',
      'Internal Tasks is the admin board of all tasks. Create a task, assign it to a person, set priority (Low / Medium / High / Urgent) and a deadline.',
      'Statuses: Pending → In Progress → On Hold → Completed, or Cancelled. Staff see their own tasks in Your Tasks and update the status there. Filters cover employee, priority, deadline, and status.',
      'Overdue tasks (deadline before today, not completed/cancelled) are highlighted. Dashboard shows pending / in progress / overdue counts.',
    ],
  },
  {
    id: 'website',
    title: '21. Website, tracking & cutover notes',
    audience: 'Admin',
    body: [
      'Public catalogue / order forms on the company website talk to the same API as this ERP. Only products with an HD photo and a description are listed; everything else is auto-hidden.',
      'Customers can track jobs with order/tracking numbers without staff login.',
      'Google Sheets is retained as backup only. New work must be done in this ERP so balances, stock, and invoices stay in one place.',
    ],
  },
];
