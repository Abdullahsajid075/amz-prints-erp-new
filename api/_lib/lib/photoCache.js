/**
 * Photos are saved inside the products, customers and purchases tables, so reading a table
 * with its photos moves megabytes, and Supabase stops a project that sends out
 * more than its egress quota. This keeps the photos here: lists read only the
 * small columns each time, and a photo is read again only after it changed.
 *
 * Kept on disk as well, because the hosting stops an idle server after 5 minutes.
 * db.js reports every write, so a changed photo shows at once. A photo changed
 * by hand in Supabase shows within MAX_AGE.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const MAX_AGE = 12 * 60 * 60 * 1000;
// A customer's photo is also written into the notes (see withCustomerPhoto).
// The pictures of a purchase order are inside its lines.
const PHOTO_COLUMNS = { products: ['image', 'images'], customers: ['photo', 'image', 'notes'], purchases: ['items'] };

const stores = new Map(); // table -> { at, stamp, rows: Map(id -> photo columns) }
const changes = new Map(); // table -> how many times photos were dropped

/** One folder per database, so a server moved to another database never shows the old one's photos. */
function folder() {
  if (process.env.ERP_CACHE_DIR === 'off') return '';
  const name = createHash('sha256').update(String(process.env.SUPABASE_URL)).digest('hex').slice(0, 16);
  return path.join(process.env.ERP_CACHE_DIR || os.tmpdir(), `amz-erp-${name}`);
}

function writeFile(name, value) {
  const dir = folder();
  if (!dir) return 0;
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, name);
    const temporary = `${file}.${process.pid}`;
    fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
    fs.renameSync(temporary, file);
    return fs.statSync(file).mtimeMs;
  } catch (error) {
    console.error('cache file', error.message);
    return 0;
  }
}

function readFile(name) {
  const dir = folder();
  if (!dir) return null;
  try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch { return null; }
}

function fileStamp(table) {
  const dir = folder();
  if (!dir) return 0;
  try { return fs.statSync(path.join(dir, `${table}.json`)).mtimeMs; } catch { return 0; }
}

function openStore(table) {
  const stamp = fileStamp(table);
  let store = stores.get(table);
  // The file is newer when another copy of this server changed it.
  if (!store || store.stamp !== stamp) {
    const saved = readFile(`${table}.json`);
    store = saved ? { at: saved.at, stamp, rows: new Map(saved.rows) } : { at: 0, stamp, rows: new Map() };
    stores.set(table, store);
  }
  return Date.now() - store.at > MAX_AGE ? { at: 0, rows: new Map() } : store;
}

function saveStore(table, store) {
  stores.set(table, { ...store, stamp: writeFile(`${table}.json`, { at: store.at, rows: [...store.rows] }) });
}

/**
 * Adds the photo columns to rows read without them. `load(columns, ids)`
 * reads those columns for these ids, or for the whole table without ids.
 */
async function withPhotos(table, rows, load) {
  const columns = PHOTO_COLUMNS[table];
  const store = openStore(table);
  const photos = new Map(store.rows);
  const wanted = ['id', ...columns].join(',');
  const missing = rows.filter((row) => !photos.has(row.id)).map((row) => row.id);
  if (missing.length) {
    const before = changes.get(table) || 0;
    const loaded = [];
    if (missing.length > 100) loaded.push(...await load(wanted));
    else for (let i = 0; i < missing.length; i += 20) loaded.push(...await load(wanted, missing.slice(i, i + 20)));
    for (const row of loaded) photos.set(row.id, Object.fromEntries(columns.map((column) => [column, row[column]])));
    // A photo saved while this was reading may be missing from it: use the answer once, do not keep it.
    if ((changes.get(table) || 0) === before) saveStore(table, { at: store.at || Date.now(), rows: photos });
  }
  return rows.map((row) => ({ ...row, ...photos.get(row.id) }));
}

function dropPhotos(table, ids) {
  changes.set(table, (changes.get(table) || 0) + 1);
  const store = openStore(table);
  if (ids) {
    const rows = new Map(store.rows);
    ids.forEach((id) => rows.delete(id));
    saveStore(table, { at: store.at, rows });
  } else {
    saveStore(table, { at: 0, rows: new Map() });
  }
}

/** Called for every write to the database, with the request exactly as it was sent. */
function noteWrite(table, method, url, body) {
  const columns = PHOTO_COLUMNS[table];
  if (!columns) return;
  let sent = null;
  try { sent = body ? [].concat(JSON.parse(body)) : []; } catch { /* unreadable: treated as a photo change */ }
  if (method === 'PATCH' && sent && !sent.some((row) => columns.some((column) => column in row))) return;
  const one = url.searchParams.get('id');
  if (one?.startsWith('eq.')) dropPhotos(table, [one.slice(3)]);
  else if (method === 'POST' && sent?.length && sent.every((row) => row.id)) dropPhotos(table, sent.map((row) => row.id));
  else dropPhotos(table);
}

const clearPhotos = () => Object.keys(PHOTO_COLUMNS).forEach((table) => dropPhotos(table));

module.exports = { withPhotos, noteWrite, clearPhotos, folder, writeFile, readFile };
