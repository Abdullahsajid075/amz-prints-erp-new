/**
 * A daily copy of the whole online database, kept on the web server, so it survives a lost
 * or damaged Supabase project. Settings > System lists the files and downloads them.
 *
 * The file layout is the one local/lib/sources.js writes: the shape, "table<TAB>rows" lines,
 * then "#end<TAB>count". The office computer's local ERP restores it, and from there it can
 * fill an empty Supabase project.
 *
 * The hosting stops an idle server, so no timer would be reliable: the first request of a
 * day starts the backup. A day without any request has nothing new to save.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const zlib = require('node:zlib');
const { once } = require('node:events');
const { supabase } = require('../db');
const { today } = require('./util');
const { withPhotos } = require('./photoCache');

const PAGE = 200;
const KEEP_DAILY = 14;
const KEEP_MONTHLY = 6;
const RETRY_AFTER = 30 * 60 * 1000;
const STUCK_AFTER = 20 * 60 * 1000;
const LATE_AFTER = 2 * 24 * 60 * 60 * 1000;
// Counters for open screens, rebuilt by the ERP itself.
const DERIVED = ['erp_order_revision', 'erp_order_changes'];
// The server's own copy of these is complete. Its copy of purchases leaves the pictures out.
const CACHED_PHOTOS = { products: ['image', 'images'], customers: ['photo', 'image', 'notes'] };
const FILE_NAME = /^daily-\d{4}-\d{2}-\d{2}-online\.erpbackup$/;

const folder = () => process.env.ERP_BACKUP_DIR || path.join(os.homedir(), 'erp-backups');
const inFolder = (name) => path.join(folder(), name);
/** Only the live server: not a developer's computer, and not the local ERP, which makes its own files. */
const enabled = () => Boolean(process.env.SUPABASE_URL) && process.env.ERP_CACHE_DIR !== 'off'
  && Boolean(process.env.ERP_BACKUP_DIR || process.env.NODE_ENV === 'production');

function readStatus() {
  try { return JSON.parse(fs.readFileSync(inFolder('status.json'), 'utf8')); } catch { return {}; }
}
function saveStatus(change) {
  const next = { ...readStatus(), ...change };
  const temporary = inFolder(`status.${process.pid}`);
  fs.writeFileSync(temporary, JSON.stringify(next), { mode: 0o600 });
  fs.renameSync(temporary, inFolder('status.json'));
  return next;
}

/** Tables, columns and keys as the live database has them; it can differ from schema.sql. */
async function readShape() {
  const key = process.env.SUPABASE_API_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.SUPABASE_SECRET_KEY || process.env.sb_secret;
  const answer = await fetch(`${String(process.env.SUPABASE_URL).replace(/\/+$/, '')}/rest/v1/`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!answer.ok) throw new Error(`Supabase did not list its tables (${answer.status}).`);
  const { definitions = {} } = await answer.json();
  const shape = Object.entries(definitions).filter(([table]) => !DERIVED.includes(table)).map(([table, { properties = {} }]) => ({
    table,
    cols: Object.entries(properties).map(([name, column]) => ({ name, type: column.format || 'text' })),
    pk: Object.entries(properties).filter(([, column]) => /<pk\/>/.test(column.description || '')).map(([name]) => name),
  })).sort((a, b) => (a.table < b.table ? -1 : 1));
  if (!['orders', 'customers', 'payments'].every((name) => shape.some((entry) => entry.table === name))) {
    throw new Error('The ERP tables were not found in the database.');
  }
  return shape;
}

// Readers of the file end a line at these two characters as well.
const oneLine = (value) => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
/** Numbers travel as text: JavaScript would round a very long one. The database reads both the same. */
const selection = ({ cols }, columns) => columns.map((name) => (
  /^(bigint|numeric)/.test(cols.find((col) => col.name === name).type) ? `"${name}"::text` : `"${name}"`)).join(',');

/** Yields every row in pages, and fails rather than return fewer rows than the table has. */
async function* pages(entry, columns) {
  const { table, pk } = entry;
  let last;
  let found = 0;
  let expected = 0;
  for (;;) {
    let query = supabase.from(table).select(selection(entry, columns), last === undefined ? { count: 'exact' } : {});
    pk.forEach((name) => { query = query.order(name); });
    // Going on from the last key stays right when a row is added or deleted meanwhile.
    if (pk.length === 1) {
      if (last !== undefined) query = query.gt(pk[0], last);
      query = query.limit(PAGE);
    } else {
      query = query.range(found, found + PAGE - 1);
    }
    const { data, error, count } = await query;
    if (error) throw new Error(`${table}: ${error.message}`);
    if (last === undefined) expected = count ?? 0;
    if (!data.length) break;
    found += data.length;
    last = pk.length === 1 ? data[data.length - 1][pk[0]] : null;
    yield data;
  }
  if (found < expected) throw new Error(`${table}: ${found} of ${expected} rows could be read.`);
}

async function* tableRows(entry) {
  const columns = entry.cols.map((col) => col.name);
  const heavy = (CACHED_PHOTOS[entry.table] || []).filter((name) => columns.includes(name));
  if (!heavy.length || entry.pk.join() !== 'id') {
    yield* pages(entry, columns);
    return;
  }
  // Photos come from the server's own copy; reading them daily would use up Supabase's egress quota.
  const rows = [];
  for await (const page of pages(entry, columns.filter((name) => !heavy.includes(name)))) rows.push(...page);
  const complete = await withPhotos(entry.table, rows, async (_columns, ids) => {
    const wanted = ['id', ...heavy];
    if (ids) {
      const { data, error } = await supabase.from(entry.table).select(selection(entry, wanted)).in('id', ids);
      if (error) throw error;
      return data;
    }
    const all = [];
    for await (const page of pages(entry, wanted)) all.push(...page);
    return all;
  });
  for (let i = 0; i < complete.length; i += PAGE) yield complete.slice(i, i + PAGE);
}

async function writeBackup(file) {
  const shape = await readShape();
  const gzip = zlib.createGzip();
  const out = fs.createWriteStream(file, { mode: 0o600 });
  let failed;
  const finished = new Promise((resolve, reject) => { out.once('finish', resolve).once('error', reject); });
  finished.catch((error) => { failed = error; gzip.destroy(); });
  gzip.pipe(out);
  const write = async (line) => {
    if (failed) throw failed;
    if (!gzip.write(`${line}\n`)) await Promise.race([once(gzip, 'drain'), finished]);
  };
  try {
    await write(JSON.stringify(shape));
    const counts = {};
    let total = 0;
    for (const entry of shape) {
      counts[entry.table] = 0;
      for await (const rows of tableRows(entry)) {
        await write(`${entry.table}\t${oneLine(rows)}`);
        counts[entry.table] += rows.length;
        total += rows.length;
      }
    }
    await write(`#end\t${total}`);
    gzip.end();
    await finished;
    return { counts, total };
  } catch (error) {
    gzip.destroy();
    out.destroy();
    throw error;
  }
}

/** Reads the file back from the disk: a backup that cannot be opened is worse than none. */
async function checkBackup(file, { total }) {
  let found = 0;
  let last = '';
  const input = fs.createReadStream(file).pipe(zlib.createGunzip());
  for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
    const tab = line.indexOf('\t');
    if (tab > 0 && line[0] !== '#' && line[0] !== '[') found += JSON.parse(line.slice(tab + 1)).length;
    last = line.slice(0, 40);
  }
  if (found !== total || last !== `#end\t${total}`) throw new Error('The backup file could not be read back.');
}

async function revision() {
  const { data } = await supabase.from('erp_order_revision').select('revision').limit(1).maybeSingle();
  return data?.revision;
}

function listFiles() {
  let found = [];
  try { found = fs.readdirSync(folder()); } catch { return []; }
  return found.filter((name) => FILE_NAME.test(name)).sort().reverse().map((name) => {
    const { size, mtime } = fs.statSync(inFolder(name));
    return { name, size, at: mtime.toISOString() };
  });
}

/** Keeps the last 14 days, and the first file of each of the last 6 months. */
function prune() {
  const files = listFiles().map((file) => file.name);
  const firstOfMonth = new Map();
  files.forEach((name) => firstOfMonth.set(name.slice(6, 13), name));
  const keep = new Set([...files.slice(0, KEEP_DAILY), ...[...firstOfMonth.values()].slice(0, KEEP_MONTHLY)]);
  files.filter((name) => !keep.has(name)).forEach((name) => fs.rmSync(inFolder(name), { force: true }));
}

/** One backup at a time, also when the hosting runs two copies of this server. */
function takeLock() {
  const lock = inFolder('running');
  try {
    if (Date.now() - fs.statSync(lock).mtimeMs > STUCK_AFTER) fs.rmSync(lock, { force: true });
  } catch { /* not running */ }
  try { fs.writeFileSync(lock, '', { flag: 'wx', mode: 0o600 }); return true; } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

async function runBackup() {
  fs.mkdirSync(folder(), { recursive: true, mode: 0o700 });
  if (!takeLock()) throw Object.assign(new Error('A backup is already running.'), { statusCode: 409 });
  const name = `daily-${today()}-online.erpbackup`;
  const temporary = inFolder(`${name}.part`);
  try {
    // Left behind when the server was stopped during a backup.
    fs.readdirSync(folder()).filter((file) => file.endsWith('.part')).forEach((file) => fs.rmSync(inFolder(file), { force: true }));
    let result;
    for (let attempt = 1; ; attempt += 1) {
      const before = await revision();
      result = await writeBackup(temporary);
      // A sale saved halfway could be in the file without its payment, so read again; a busy shop gets the third one.
      if (attempt === 3 || await revision() === before) break;
    }
    await checkBackup(temporary, result);
    const { counts: previous } = readStatus();
    fs.renameSync(temporary, inFolder(name));
    // If most orders are suddenly gone, the older files may be the only good ones.
    const shrunk = Boolean(previous && result.counts.orders < previous.orders / 2);
    if (!shrunk) prune();
    return saveStatus({
      at: new Date().toISOString(), name, error: '', failedAt: '',
      counts: shrunk ? previous : result.counts,
      warning: shrunk ? `The database has only ${result.counts.orders} orders, before it had ${previous.orders}. No old backup was deleted.` : '',
    });
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    console.error('online backup', error.message);
    saveStatus({ error: String(error.message).slice(0, 300), failedAt: new Date().toISOString() });
    throw error;
  } finally {
    fs.rmSync(inFolder('running'), { force: true });
  }
}

let checkedDay = '';
let checkedAt = 0;
/** Called on every request, so it must cost nothing and never fail. */
function backupIfDue() {
  const day = today();
  if (!enabled() || checkedDay === day || Date.now() - checkedAt < 60 * 1000) return;
  checkedAt = Date.now();
  try {
    if (fs.existsSync(inFolder(`daily-${day}-online.erpbackup`))) { checkedDay = day; return; }
    const { failedAt } = readStatus();
    if (failedAt && Date.now() - Date.parse(failedAt) < RETRY_AFTER) return;
  } catch { return; }
  // Shortly after, so the person who opened the ERP first is not slowed down.
  setTimeout(() => { runBackup().catch(() => { /* kept in the status and the log */ }); }, 5000).unref();
}

function backupStatus() {
  const { at = '', error = '', failedAt = '', warning = '', counts = {} } = readStatus();
  return {
    enabled: enabled(), at, error, failedAt, warning,
    counts: { orders: counts.orders, customers: counts.customers, invoices: counts.invoices, payments: counts.payments },
    late: enabled() && Boolean(at || failedAt) && !(Date.now() - Date.parse(at) < LATE_AFTER),
    files: listFiles(),
  };
}

const backupFile = (name) => (FILE_NAME.test(name) && fs.existsSync(inFolder(name)) ? inFolder(name) : '');

module.exports = { runBackup, backupIfDue, backupStatus, backupFile };
