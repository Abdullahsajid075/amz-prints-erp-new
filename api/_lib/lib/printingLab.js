/**
 * The Printing Lab: which open order is with whom, and how far each person is.
 *
 * Each person on an order has one row in internal_tasks, with an id that starts with "lab_" and
 * the order's id as its title. The order keeps only the names, in assigned_designer. An order
 * that has a name but no row was given out before the lab existed, and still counts as theirs.
 */
const { supabase } = require('../db');
const { readAll } = require('./readAll');
const { cachedRead } = require('./memoCache');
const { isActiveUser } = require('./auth');
const { isAdminRole, userLabel, asArray } = require('./helpers');
const { hasLeft } = require('./staffMail');
const { isDeliveredStatus, isCancelledStatus, isPosOrder } = require('./deliveryWorkflow');
const { isJobLine } = require('./jobCosting');
const { insertRow, updateRow, deleteRow, rowsWhere, nowIso } = require('./opsStore');

const TABLE = 'internal_tasks';
const PREFIX = 'lab_';
const WORK_STATES = ['Pending', 'In Progress', 'Completed'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const plain = (value) => String(value || '').trim();
const nameKey = (value) => plain(value).toLowerCase().replace(/\s+/g, ' ');
const isLabRow = (row) => String(row?.id || '').startsWith(PREFIX);

/** On an order only the people of the Designing department are offered as its designer. */
const isDesigner = (employee) => /^design/.test(nameKey(employee?.department));

/** Everyone who can be given work: each active login, and employees without one. */
function peopleOf(users, employees) {
  // A login stops while its employee is inactive.
  const left = new Set(employees.filter(hasLeft).map((e) => String(e.id)));
  const active = users.filter((user) => isActiveUser(user) && (isAdminRole(user) || !left.has(plain(user.employee_id))));
  const working = employees.filter((e) => nameKey(e.status || 'Active') !== 'inactive');
  const linked = new Set(users.map((u) => plain(u.employee_id)).filter(Boolean));
  const same = (list, name) => list.filter((row) => nameKey(row.name) === nameKey(name));
  const staff = active.map((user) => {
    const name = userLabel(user);
    let employee = employees.find((e) => plain(user.employee_id) && String(e.id) === plain(user.employee_id));
    if (!employee && !plain(user.employee_id)) {
      // Not linked in Settings: the same name is the same person, unless two people have it.
      const matches = same(working, name).filter((e) => !linked.has(String(e.id)));
      if (matches.length === 1 && active.filter((u) => nameKey(userLabel(u)) === nameKey(name)).length === 1) [employee] = matches;
    }
    return {
      id: String(employee?.id || user.id),
      name,
      role: plain(employee?.designation || employee?.role || user.role),
      login: true,
      designer: isDesigner(employee),
      keys: [...new Set([user.id, employee?.id].filter(Boolean).map(String))],
      names: [...new Set([name, employee?.name].map(nameKey).filter(Boolean))],
    };
  });
  const known = new Set(staff.flatMap((person) => person.keys));
  const others = working.filter((e) => !known.has(String(e.id)) && plain(e.name)).map((e) => ({
    id: String(e.id), name: plain(e.name), role: plain(e.designation || e.role), login: false, designer: isDesigner(e), keys: [String(e.id)], names: [nameKey(e.name)],
  }));
  return [...staff, ...others];
}

const loadPeople = () => cachedRead('lab:people', async () => {
  const [users, employees] = await Promise.all([
    readAll('users'),
    readAll('employees', 'id,name,role,designation,department,status'),
  ]);
  return peopleOf(users, employees);
}, 15000);

const personFor = (people, key) => people.find((person) => person.keys.includes(String(key)));

/** The signed-in user as one of the people. */
function selfOf(people, user) {
  return people.find((person) => person.login && person.keys.includes(String(user.id)))
    || { id: String(user.id), name: userLabel(user), role: plain(user.role), login: true, keys: [String(user.id)], names: [nameKey(userLabel(user))] };
}

const publicPerson = ({ id, name, role, login, designer }) => ({ id, name, role, login, designer: !!designer });

const isLabOrder = (order) => !!order && nameKey(order.doc_type || 'Order') !== 'quotation'
  && !isPosOrder(order) && !isDeliveredStatus(order.status) && !isCancelledStatus(order.status);

const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

async function rowsOfOrders(orderIds) {
  const parts = await Promise.all(chunks(orderIds, 100).map((ids) => rowsWhere(
    TABLE, TABLE, (query) => query.in('title', ids), (row) => ids.includes(String(row.title)),
  )));
  return parts.flat().filter(isLabRow);
}

/** Who has the order, from its rows, or from the names on an order given out before the lab. */
function assigneesOf(order, rows, people) {
  if (rows.length) {
    return rows.map((row) => {
      const person = personFor(people, row.assignee_id);
      return {
        id: person?.id || row.assignee_id,
        keys: person?.keys || [row.assignee_id],
        name: person?.name || row.assignee_name,
        login: !!person?.login,
        status: WORK_STATES.includes(row.status) ? row.status : 'Pending',
        priority: row.priority || 'Medium',
        note: row.description || '',
        givenBy: row.created_by_name || '',
        updatedAt: row.updated_at || '',
        rowId: row.id,
      };
    });
  }
  return plain(order.assigned_designer).split(',').map(plain).filter(Boolean).map((name) => {
    const matches = people.filter((person) => person.names.includes(nameKey(name)));
    const person = matches.length === 1 ? matches[0] : null;
    return {
      id: person?.id || '', keys: person?.keys || [], name: person?.name || name, login: !!person?.login,
      status: 'Pending', priority: 'Medium', note: '', givenBy: '', updatedAt: '', rowId: '',
    };
  });
}

const isMine = (assignee, self) => assignee.keys.some((key) => self.keys.includes(key));

/** Open orders this user may see in the lab: all for an admin, else only their own. */
async function visibleOrders(user) {
  const [people, open] = await Promise.all([
    loadPeople(),
    readAll('orders', 'id,status,doc_type,remarks,assigned_designer', (query) => query
      .neq('status', 'Delivered').neq('status', 'Cancelled').neq('doc_type', 'Quotation')),
  ]);
  const orders = open.filter(isLabOrder);
  const rows = new Map();
  (await rowsOfOrders(orders.map((order) => String(order.id)))).forEach((row) => {
    rows.set(row.title, [...(rows.get(row.title) || []), row]);
  });
  const self = selfOf(people, user);
  const admin = isAdminRole(user);
  const list = orders.map((order) => {
    const assignees = assigneesOf(order, rows.get(String(order.id)) || [], people);
    return { order, assignees, mine: assignees.find((assignee) => isMine(assignee, self)) };
  }).filter((entry) => admin || entry.mine);
  return { people, self, admin, list };
}

/** Notes that other screens write into the remarks, such as money taken, are not for the lab. */
const labRemarks = (remarks) => plain(remarks).split(/\s*\|\s*/).filter((note) => note && !/^advance applied/i.test(note)).join(' | ');

/** What is to be made. No price, cost or vendor rate leaves here. */
function labLine(line) {
  const job = isJobLine(line);
  return {
    productId: line.productId || '',
    name: [line.name, line.variationName].map(plain).filter(Boolean).join(', '),
    quantity: Number(line.quantity) || 0,
    size: plain(line.size),
    material: plain(line.material),
    notes: plain(line.notes || line.description),
    isJob: job,
    ...(job ? {
      approval: line.approval || null,
      materials: asArray(line.costing.materials).filter((m) => m.name).map((m) => ({
        name: m.name, count: Number(m.sheets) || 0, unit: m.unit === 'own' ? plain(m.unitLabel) : 'sheets',
      })),
      services: asArray(line.costing.services).filter((s) => s.name).map((s) => ({
        name: s.name, vendor: s.outside ? plain(s.vendorName) || 'Vendor' : '',
      })),
    } : {}),
  };
}

const forScreen = ({ keys, rowId, ...assignee }) => assignee;

async function listLab(user) {
  const { people, self, admin, list } = await visibleOrders(user);
  const details = new Map();
  await Promise.all(chunks(list.map(({ order }) => String(order.id)), 100).map(async (ids) => {
    const { data, error } = await supabase.from('orders')
      .select('id,order_id,date,customer_name,status,delivery_date,products,remarks,created_at').in('id', ids);
    if (error) throw error;
    data.forEach((row) => details.set(String(row.id), row));
  }));
  return {
    self: publicPerson(self),
    ...(admin ? { people: people.map(publicPerson) } : {}),
    jobs: list.filter(({ order }) => details.has(String(order.id))).map(({ order, assignees, mine }) => {
      const row = details.get(String(order.id));
      return {
        id: row.id,
        orderId: row.order_id || row.id,
        date: row.date || '',
        customerName: row.customer_name || '',
        status: row.status || '',
        deliveryDate: String(row.delivery_date || '').slice(0, 10),
        remarks: labRemarks(row.remarks),
        lines: asArray(row.products).map(labLine),
        assignees: assignees.map(forScreen),
        mine: mine ? forScreen(mine) : null,
      };
    }),
  };
}

/** Tasks an admin gave this user, or that they wrote for themselves. An admin sees all. */
function mayUseTask(row, user, self) {
  return isAdminRole(user) || self.keys.includes(plain(row.assignee_id)) || plain(row.created_by) === String(user.id)
    || (!plain(row.assignee_id) && !!plain(row.assignee_name) && self.names.includes(nameKey(row.assignee_name)));
}

async function listTasks(user) {
  const [people, rows] = await Promise.all([
    loadPeople(),
    rowsWhere(TABLE, TABLE, (query) => query.not('id', 'like', `${PREFIX.replace('_', '\\_')}%`), () => true),
  ]);
  const self = selfOf(people, user);
  return rows.filter((row) => !isLabRow(row) && mayUseTask(row, user, self))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

const isOpenTask = (row) => !['Completed', 'Cancelled'].includes(row.status);

/** The numbers beside the menu entries: an admin's orders waiting for a person, a worker's own open work. */
async function labCounts(user) {
  const [{ admin, self, list }, tasks] = await Promise.all([visibleOrders(user), listTasks(user)]);
  return {
    jobs: list.filter(({ assignees, mine }) => (admin ? !assignees.length || (mine && mine.status !== 'Completed') : mine.status !== 'Completed')).length,
    tasks: tasks.filter((row) => isOpenTask(row) && (self.keys.includes(plain(row.assignee_id))
      || (!admin && self.names.includes(nameKey(row.assignee_name))))).length,
  };
}

const rowFor = (order, person, user, extra = {}) => ({
  id: `${PREFIX}${order.id}_${person.id}`,
  title: String(order.id),
  description: '',
  assignee_id: person.id,
  assignee_name: person.name,
  priority: 'Medium',
  status: 'Pending',
  deadline: '',
  created_by: String(user.id),
  created_by_name: userLabel(user),
  created_at: nowIso(),
  updated_at: nowIso(),
  ...extra,
});

/** Gives one order to exactly these people. Whoever keeps it also keeps their progress. */
async function giveOrder(order, chosen, user, { note, priority } = {}) {
  const people = await loadPeople();
  const rows = await rowsOfOrders([String(order.id)]);
  const kept = new Set();
  for (const person of chosen) {
    const row = rows.find((r) => person.keys.includes(String(r.assignee_id)));
    const changes = {
      ...(note != null ? { description: plain(note).slice(0, 1000) } : {}),
      ...(PRIORITIES.includes(priority) ? { priority } : {}),
    };
    if (row) {
      kept.add(row.id);
      if (Object.keys(changes).length) await updateRow(TABLE, TABLE, row.id, { ...changes, updated_at: nowIso() });
    } else await insertRow(TABLE, TABLE, rowFor(order, person, user, changes));
  }
  for (const row of rows) if (!kept.has(row.id)) await deleteRow(TABLE, TABLE, row.id);
  const names = chosen.map((person) => person.name.replace(/,/g, ' ')).join(', ');
  const { error } = await supabase.from('orders').update({ assigned_designer: names }).eq('id', order.id);
  if (error) throw error;
  return { names, assignees: assigneesOf({ assigned_designer: names }, await rowsOfOrders([String(order.id)]), people).map(forScreen) };
}

async function loadOpenOrder(orderId) {
  const { data, error } = await supabase.from('orders').select('id,order_id,status,doc_type,remarks,assigned_designer').eq('id', plain(orderId)).maybeSingle();
  if (error) throw error;
  if (!data) fail('Order not found', 404);
  if (!isLabOrder(data)) fail(`Order ${data.order_id || data.id} is already closed.`, 409);
  return data;
}

/** An admin gives one or more orders to people. An empty list takes them back. */
async function assignOrders(body, user) {
  if (!isAdminRole(user)) fail('Only an admin can give an order to someone.', 403);
  const orderIds = [...new Set(asArray(body.orderIds).map(plain).filter(Boolean))];
  if (!orderIds.length) fail('Select an order first.');
  if (orderIds.length > 100) fail('Select at most 100 orders at once.');
  const people = await loadPeople();
  const chosen = [...new Set(asArray(body.assignees).map(plain).filter(Boolean))]
    .map((key) => personFor(people, key) || fail('One of these people is not active any more. Reload the page.', 409));
  const orders = [];
  for (const orderId of orderIds) orders.push(await loadOpenOrder(orderId));
  const saved = [];
  for (const order of orders) saved.push({ id: order.id, ...(await giveOrder(order, [...new Set(chosen)], user, body)) });
  return { orders: saved };
}

/** Staff who book an order keep it. An admin's order waits for an admin unless they chose a designer. */
async function assignNewOrder(order, user, chosenIds = []) {
  const people = await loadPeople();
  const chosen = isAdminRole(user)
    ? asArray(chosenIds).map((key) => personFor(people, plain(key))).filter((person) => person?.designer)
    : [selfOf(people, user)];
  return chosen.length ? (await giveOrder(order, [...new Set(chosen)], user)).names : null;
}

/** The person's own progress on an order they have. */
async function setWork(orderId, status, user) {
  if (!WORK_STATES.includes(status)) fail('Choose Pending, In Progress or Completed.');
  const order = await loadOpenOrder(orderId);
  const people = await loadPeople();
  const self = selfOf(people, user);
  const rows = await rowsOfOrders([String(order.id)]);
  const assignees = assigneesOf(order, rows, people);
  const mine = assignees.find((assignee) => isMine(assignee, self));
  if (!mine) fail('This order is not given to you.', 403);
  if (mine.rowId) await updateRow(TABLE, TABLE, mine.rowId, { status, updated_at: nowIso() });
  else {
    // Given out before the lab existed: everyone named on it gets a row now.
    for (const { id: key } of assignees) {
      const person = key && personFor(people, key);
      if (person) await insertRow(TABLE, TABLE, rowFor(order, person, user, person.id === self.id ? { status } : {}));
    }
  }
  return forScreen({ ...mine, status, updatedAt: nowIso() });
}

async function forgetOrder(orderId) {
  for (const row of await rowsOfOrders([String(orderId)])) await deleteRow(TABLE, TABLE, row.id);
}

module.exports = {
  assignNewOrder,
  assignOrders,
  forgetOrder,
  isLabRow,
  isDesigner,
  labCounts,
  listLab,
  listTasks,
  loadPeople,
  mayUseTask,
  peopleOf,
  personFor,
  publicPerson,
  selfOf,
  setWork,
};
