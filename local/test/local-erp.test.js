/** Runs the prepared program (local/out/app) against made-up "online" and "backup" databases. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { after, before, test } = require('node:test');
const pg = require('pg');
const { connect, parseConnection } = require('../lib/sources');

const APP = process.env.AMZ_ERP_APP || path.join(__dirname, '..', 'out', 'app');
const exe = process.platform === 'win32' ? '.exe' : '';
const BIN = path.join(APP, 'runtime', 'postgres', 'bin');
const NODE = process.platform === 'win32' ? path.join(APP, 'runtime', 'node.exe') : process.execPath;
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'amz erp ')); // the space is on purpose
const CLOUD = path.join(WORK, 'cloud');
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
let cloudPort;
let online;
let backup;

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const cloudUrl = (name, password = 'pw') => `postgresql://postgres:${password}@127.0.0.1:${cloudPort}/${name}`;
const ctl = (...args) => execFileSync(path.join(BIN, `pg_ctl${exe}`), args, { stdio: 'ignore' });

class Office {
  constructor(name) { this.name = name; this.data = path.join(WORK, name); }

  async start() {
    this.port ??= await freePort();
    fs.mkdirSync(this.data, { recursive: true });
    const file = path.join(this.data, 'config.json');
    this.child = spawn(NODE, [path.join(APP, 'server.js')], { env: { ...process.env, AMZ_ERP_DATA: this.data, AMZ_ERP_PORT: String(this.port) }, stdio: ['ignore', 'pipe', 'pipe'] });
    this.log = '';
    this.child.stdout.on('data', (d) => { this.log += d; });
    this.child.stderr.on('data', (d) => { this.log += d; });
    for (let i = 0; i < 240; i += 1) {
      if (this.log.includes('is ready')) { this.config = JSON.parse(fs.readFileSync(file, 'utf8')); return this; }
      if (this.child.exitCode != null) break;
      await wait(250);
    }
    throw new Error(`did not start: ${this.log}`);
  }

  async stop() {
    const gone = new Promise((resolve) => { this.child.once('exit', resolve); });
    await this.local('stop');
    await gone;
  }

  async local(action, body = {}, headers = { 'x-erp-local': '1' }) {
    const res = await fetch(`http://127.0.0.1:${this.port}/local/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: res.status, ...await res.json() };
  }

  status() { return fetch(`http://127.0.0.1:${this.port}/local/api/status`).then((r) => r.json()); }

  async erp(method, apiPath, body) {
    const url = new URL(`http://127.0.0.1:${this.port}/api`);
    url.searchParams.set('path', apiPath);
    if (this.token) url.searchParams.set('token', this.token);
    const res = await fetch(url, { method, headers: { 'content-type': 'text/plain' }, body: body && JSON.stringify(body) });
    return res.json();
  }

  async login(username, password) {
    const answer = await this.erp('POST', '/auth/login', { username, password });
    this.token = answer.token;
    return answer;
  }
}

const PHOTO = `data:image/png;base64,${'iVBORw0KGgo'.repeat(18000)}`;

before(async () => {
  cloudPort = await freePort();
  const passwordFile = path.join(WORK, 'pw');
  fs.writeFileSync(passwordFile, 'pw');
  execFileSync(path.join(BIN, `initdb${exe}`), ['-D', CLOUD, '-U', 'postgres', '-E', 'UTF8', '--locale=C', '--auth=scram-sha-256', `--pwfile=${passwordFile}`], { stdio: 'ignore' });
  ctl('start', '-D', CLOUD, '-w', '-l', path.join(WORK, 'cloud.log'), '-o', `-p ${cloudPort} -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c fsync=off`);
  const root = new pg.Client(cloudUrl('postgres'));
  await root.connect();
  await root.query('create database online');
  await root.query('create database backup');
  // Like the "postgres" user of a real Supabase project: owner of the database, but no superuser.
  await root.query("create role mover login password 'pw' createrole bypassrls");
  await root.query('grant set on parameter session_replication_role to mover');
  await root.query('create database live owner mover');
  await root.query('create database spare owner mover');
  await root.query('create role anon; create role authenticated; create role service_role bypassrls;');
  await root.end();
  online = new pg.Client(cloudUrl('online'));
  await online.connect();
  const api = path.join(APP, 'api');
  for (const name of ['schema.sql', ...fs.readdirSync(path.join(api, 'migrations')).sort().map((n) => `migrations/${n}`)]) {
    await online.query(fs.readFileSync(path.join(api, name), 'utf8'));
  }
  // The live database has drifted from the repository before; the copy must cope.
  await online.query(`
    drop index orders_short_tracking_unique;
    alter table customers add column old_note text;
    create table old_ledger (id bigint primary key, amount numeric(12,2));
    insert into old_ledger values (1, 10.50), (9007199254740993, 2.25);
    update users set password = 'Office#2026' where id = 'user_admin';
    insert into customers (id, name, phone, credit_balance, old_note)
      select 'c' || i, case when i = 7 then E'علی "Traders"\\t\\\\ نیا' else 'Customer ' || i end, '0300' || i, 0.10 + i, 'n' || i from generate_series(1, 1500) i;
    insert into orders (id, order_id, date, customer_id, customer_name, total_amount, advance_payment, balance_amount, tracking_number, products)
      select 'o' || i, 'ORD-' || i, '2026-12-20', 'c' || (i % 1500 + 1), 'Customer', 12345678901234567.89, 0, 100, '12ABC', '[{"name":"Card","quantity":2,"rate":50.5}]'
      from generate_series(1, 1200) i;
    insert into settings (key, value) values ('company', '{"name":"AMZ"}'), ('odd', '"[]"');
  `);
  await online.query("insert into products (id, name, full_description, image, images) values ('p1', 'Mug', 'White mug', $1, $2)", [PHOTO, JSON.stringify([PHOTO])]);
  backup = new pg.Client(cloudUrl('backup'));
  await backup.connect();
  await backup.query('create table public.orders (mine int); insert into public.orders values (5)');
});

after(async () => {
  for (const office of [first, second]) if (office.child && office.child.exitCode == null) await office.stop().catch(() => office.child.kill());
  await online?.end();
  await backup?.end();
  ctl('stop', '-D', CLOUD, '-m', 'fast', '-w');
  fs.rmSync(WORK, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

test('the real Supabase pooler presents a certificate this program trusts', { skip: !process.env.CHECK_SUPABASE_TLS }, async () => {
  const settings = parseConnection('postgresql://postgres.nosuchproject:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres');
  await assert.rejects(connect(settings), (error) => !/certificate|self.signed/i.test(error.message) && (console.log(error.message), true));
});

const first = new Office('first');
const second = new Office('second');

test('connection strings as the Supabase dashboard shows them', () => {
  const url = 'postgresql://postgres.abcd:[YOUR-PASSWORD]@aws-0-eu-west-1.pooler.supabase.com:6543/postgres';
  const got = parseConnection(url, 'p@ss/w#rd');
  assert.equal(got.password, 'p@ss/w#rd');
  assert.equal(got.port, 5432);
  assert.ok(got.ssl.ca.includes('BEGIN CERTIFICATE'));
  assert.equal(parseConnection('postgresql://u:a%40b@h/db').password, 'a@b');
  assert.throws(() => parseConnection(url), /password/);
  assert.throws(() => parseConnection('postgresql://postgres:x@db.abcd.supabase.co:5432/postgres'), /Session pooler/);
  assert.throws(() => parseConnection('https://abcd.supabase.co'), /postgresql/);
});

test('first start asks for setup and closes the published password', async () => {
  await first.start();
  const page = await fetch(`http://127.0.0.1:${first.port}/`);
  assert.ok(page.url.endsWith('/local/'));
  assert.equal((await fetch(`http://127.0.0.1:${first.port}/api?path=/orders`)).status, 503);
  assert.equal((await first.local('import', {}, {})).status, 403);
  const foreign = await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: first.port, path: '/local/api/status', headers: { host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(foreign, 403);
});

test('wrong password, then a complete copy of the online data', async () => {
  const wrong = await first.local('import', { connection: cloudUrl('online', '[YOUR-PASSWORD]'), password: 'no' });
  assert.match(wrong.error, /password ghalat/i);
  const empty = await first.local('import', { connection: cloudUrl('postgres') });
  assert.match(empty.error, /ERP ka data nahi mila/);
  const done = await first.local('import', { connection: cloudUrl('online', '[YOUR-PASSWORD]'), password: 'pw' });
  assert.equal(done.error, undefined);
  assert.equal(done.counts.orders, 1200);
  assert.equal(done.counts.customers, 1501);
  assert.equal(done.counts.old_ledger, 2);
  assert.match(done.warnings.join(), /orders_short_tracking_unique/);
});

test('the ERP works on the copied data', async () => {
  assert.ok((await first.login('admin', 'admin123')).token == null, 'published password must not work');
  assert.ok((await first.login('admin', 'Office#2026')).token);
  const customers = await first.erp('GET', '/customers');
  assert.equal(customers.length, 1501);
  assert.ok(customers.some((c) => c.name === 'علی "Traders"\t\\ نیا'));
  assert.equal((await first.erp('GET', '/orders')).length, 1200);
  const products = await first.erp('GET', '/products');
  assert.equal(products[0].image, PHOTO);
  const page = await (await fetch(`http://127.0.0.1:${first.port}/orders`)).text();
  assert.ok(page.includes('/local/notice.js') && page.includes('id="root"'));
  assert.ok((await (await fetch(`http://127.0.0.1:${first.port}/local/qr?data=x`)).text()).startsWith('<svg'));
});

test('only changes go to the backup, and nothing else there is touched', async () => {
  const done = await first.local('setBackup', { connection: cloudUrl('backup') });
  assert.equal(done.error, undefined);
  assert.ok(done.sent > 2700);
  assert.equal((await first.local('backupNow')).sent, 0);
  const made = await first.erp('POST', '/customers', { name: 'New Shop', phone: '03111234567' });
  assert.ok(made.id);
  const next = await first.local('backupNow');
  assert.equal(next.sent, 1);
  assert.equal((await backup.query("select count(*)::int n from erp_backup.rows where table_name='customers' and deleted_at is null")).rows[0].n, 1502);
  assert.equal((await backup.query('select mine from public.orders')).rows[0].mine, 5);
  await first.erp('DELETE', `/customers/${made.id}`);
  const last = await first.local('backupNow');
  assert.equal(last.removed, 1);
  assert.equal((await backup.query('select data->>\'name\' n from erp_backup.rows where deleted_at is not null')).rows[0].n, 'New Shop');
  const blocked = await first.local('import', { connection: cloudUrl('backup') });
  assert.match(blocked.error, /backup wala Supabase/);
});

test('an empty project becomes the online database, and one in use is refused', async () => {
  const live = `postgresql://mover:pw@127.0.0.1:${cloudPort}/live`;
  const used = await first.local('linkOnline', { connection: cloudUrl('backup') });
  assert.match(used.error, /pehle se tables/);
  const done = await first.local('linkOnline', { connection: live });
  assert.equal(done.error, undefined);
  assert.equal(done.counts.orders, 1200);
  assert.equal((await first.local('linkOnline', { connection: live })).code, 'ERP_FOUND');
  const db = new pg.Client(live);
  await db.connect();
  try {
    for (const table of ['customers', 'orders', 'products', 'old_ledger']) {
      const sql = `select md5(string_agg(d, '|' order by d collate "C")) as sum from (select to_jsonb(t)::text from public.${table} t) x(d)`;
      assert.equal((await db.query(sql)).rows[0].sum, (await online.query(sql)).rows[0].sum, table);
    }
    const { rows } = await db.query(`select c.relname, c.relrowsecurity as rls,
      has_table_privilege('anon', c.oid, 'select') as anon, has_table_privilege('service_role', c.oid, 'select,insert,update,delete') as server
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`);
    assert.ok(rows.length > 18);
    for (const row of rows) assert.deepEqual({ ...row, relname: '' }, { relname: '', rls: true, anon: false, server: true }, row.relname);
    const { rows: [fn] } = await db.query("select has_function_privilege('anon', 'erp_order_feed(bigint, boolean)', 'execute') as anon, has_function_privilege('service_role', 'erp_order_feed(bigint, boolean)', 'execute') as server");
    assert.deepEqual(fn, { anon: false, server: true });
    // The ERP's own triggers work there afterwards.
    await db.query("insert into customers (id, name, phone) values ('zz', 'Test', '03001234567')");
    assert.equal((await db.query("select customer_code from customers where id = 'zz'")).rows[0].customer_code, 'TEST-4567');
    await db.query("delete from customers where id = 'zz'");
  } finally { await db.end(); }
});

test('data survives a restart', async () => {
  await first.stop();
  await first.start();
  assert.ok((await first.login('admin', 'Office#2026')).token);
  assert.equal((await first.erp('GET', '/customers')).length, 1501);
  const { backup: state } = await first.status();
  assert.equal(state.connected, true);
});

test('another computer restores the backup exactly and cannot overwrite it by accident', async () => {
  await second.start();
  const done = await second.local('restoreCloud', { connection: cloudUrl('backup') });
  assert.equal(done.error, undefined);
  assert.equal(done.counts.customers, 1501);
  assert.ok((await second.login('admin', 'Office#2026')).token);

  const refused = await second.local('setBackup', { connection: cloudUrl('backup') });
  assert.equal(refused.code, 'OTHER_BACKUP');
  const taken = await second.local('setBackup', { connection: cloudUrl('backup'), takeOver: true });
  assert.equal(taken.error, undefined);
  assert.match((await first.local('backupNow')).error, /kisi aur computer/);

  // Row by row, the backup equals the online original.
  const sum = (sql) => `select md5(string_agg(d, '|' order by d collate "C")) as sum from (${sql}) x(d)`;
  for (const table of ['customers', 'orders', 'products', 'settings', 'old_ledger', 'users']) {
    // Sign-in may replace a plain password by its hash, so that one field is left out.
    const { rows: [a] } = await online.query(sum(`select (to_jsonb(t) - 'password')::text from public.${table} t`));
    const { rows: [b] } = await backup.query(sum(`select (data - 'password')::text from erp_backup.rows where table_name = '${table}' and deleted_at is null`));
    assert.ok(a.sum);
    assert.equal(b.sum, a.sum, table);
  }
});

test('the daily file restores, and a damaged one is refused without losing data', async () => {
  let files = [];
  for (let i = 0; i < 40 && !files.length; i += 1) { await wait(500); files = (await second.status()).files; }
  const daily = files.find((f) => f.name.startsWith('daily-'));
  assert.ok(daily);
  const folder = path.join(second.data, 'backups');
  const good = fs.readFileSync(path.join(folder, daily.name));
  fs.writeFileSync(path.join(folder, 'daily-2000-01-01.erpbackup'), good.subarray(0, good.length - 2000));
  assert.match((await second.local('restoreFile', { name: 'daily-2000-01-01.erpbackup' })).error, /kharab/);
  assert.match((await second.local('restoreFile', { name: '../config.json' })).error, /nahi mili/);
  await second.erp('DELETE', '/customers/c1');
  const done = await second.local('restoreFile', { name: daily.name });
  assert.equal(done.error, undefined);
  assert.equal((await second.erp('GET', '/customers')).length, 1501);
});

test('office and website both work, online down or not, and nothing is lost or doubled', async () => {
  const dbs = {};
  for (const name of ['live', 'spare']) {
    dbs[name] = new pg.Client(`postgresql://mover:pw@127.0.0.1:${cloudPort}/${name}`);
    await dbs[name].connect();
  }
  const { live, spare } = dbs;
  const url = (name) => ({ connection: `postgresql://mover:pw@127.0.0.1:${cloudPort}/${name}` });
  const local = new pg.Client({ host: '127.0.0.1', port: Number(fs.readFileSync(path.join(first.data, 'database', 'postmaster.pid'), 'utf8').split('\n')[3]), user: 'postgres', password: first.config.databasePassword, database: 'postgres' });
  await local.connect();
  await local.query('set timezone to UTC');
  await live.query('set timezone to UTC');
  await spare.query('set timezone to UTC');
  const same = async (...all) => {
    const sums = [];
    for (const db of all) {
      const { rows } = await db.query("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not like 'erp_order_%' order by 1");
      const sum = {};
      for (const { t } of rows) sum[t] = (await db.query(`select md5(string_agg(d, '|' order by d collate "C")) as sum from (select to_jsonb(t)::text from public."${t}" t) x(d)`)).rows[0].sum;
      sums.push(sum);
    }
    sums.slice(1).forEach((sum) => assert.deepEqual(sum, sums[0]));
  };
  const good = async (action, body) => {
    const answer = await first.local(action, body);
    assert.equal(answer.error, undefined, action);
    return answer;
  };
  const one = async (db, sql) => Object.values((await db.query(sql)).rows[0] || {})[0];
  try {
    await good('onlineNow');
    await same(local, live);
    assert.deepEqual([(await good('onlineNow')).toOnline, (await good('onlineNow')).toOffice], [0, 0]);

    // The office changes a price and a photo, the website brings a customer and an order.
    const NEW_PHOTO = `${PHOTO}AAAA`;
    await local.query("update products set name = 'Cup', images = $1 where id = 'p1'", [JSON.stringify([NEW_PHOTO])]);
    await live.query("insert into customers (id, name, phone) values ('web1', 'Web', '03330000001')");
    await live.query("insert into orders (id, order_id, date, customer_id, status, total_amount) values ('wo1', 'ORD-5001ONL', '2026-12-24', 'web1', 'Pending', 700.10)");
    const made = await first.erp('POST', '/orders', { customerId: 'c5', customerName: 'Customer 5', customerPhone: '03005', products: [{ name: 'Card', quantity: 1, rate: 50 }], totalAmount: 50, status: 'Pending' });
    assert.match(made.orderId, /^ORD-\d+DEX$/);
    const round = await good('onlineNow');
    assert.equal(round.conflicts, 0);
    await same(local, live);
    assert.equal(await one(live, "select images ->> 0 from products where id = 'p1'"), NEW_PHOTO);
    assert.ok((await first.erp('GET', '/orders')).some((order) => order.orderId === 'ORD-5001ONL' && order.totalAmount === 700.10));

    // One row, different columns: both changes stay. The same column: the office's stays and the other is noted.
    await local.query("update customers set address = 'Office address', name = 'Office name' where id = 'web1'");
    await live.query("update customers set email = 'web@example.com', name = 'Web name' where id = 'web1'");
    await local.query("update counters set last_number = 40 where id = 'seq_ord'");
    await live.query("update counters set last_number = 60 where id = 'seq_ord'");
    assert.equal((await good('onlineNow')).conflicts, 1);
    await same(local, live);
    assert.deepEqual((await live.query("select name, address, email from customers where id = 'web1'")).rows[0], { name: 'Office name', address: 'Office address', email: 'web@example.com' });
    assert.equal(Number(await one(local, "select last_number from counters where id = 'seq_ord'")), 60);
    const { conflicts } = (await first.status()).online;
    assert.deepEqual([conflicts[0].table, conflicts[0].id, conflicts[0].columns], ['customers', 'web1', ['name']]);

    // Deletions travel both ways, unless the other side has worked on the row since. New tables travel too.
    await local.query("delete from customers where id in ('c11', 'c12')");
    await live.query("delete from customers where id in ('c13', 'c14'); update customers set name = 'Kept' where id = 'c12'");
    await local.query("update customers set name = 'Kept' where id = 'c14'; create table later (id int primary key, note text); insert into later values (1, 'x')");
    await good('onlineNow');
    await same(local, live);
    assert.deepEqual((await live.query("select id, name from customers where id in ('c11', 'c12', 'c13', 'c14') order by id")).rows, [{ id: 'c12', name: 'Kept' }, { id: 'c14', name: 'Kept' }]);

    // An online database that lost its rows must not empty the office.
    await live.query('create table kept as select * from orders; delete from orders');
    const refused = await first.local('onlineNow');
    assert.equal(refused.code, 'MANY_DELETED');
    assert.ok(await one(local, 'select count(*)::int from orders') > 1200);
    await live.query('insert into orders select * from kept; drop table kept');
    await good('onlineNow');
    await same(local, live);

    // An older file brought back here does not remove what the website added since.
    const file = (await first.status()).files.find((f) => f.name.startsWith('before-')).name;
    await good('restoreFile', { name: file });
    await good('onlineNow');
    await same(local, live);
    assert.equal(await one(local, "select order_id from orders where id = 'wo1'"), 'ORD-5001ONL');

    // The spare gets the same copy, then takes over.
    await good('setSpare', url('spare'));
    await same(local, live, spare);
    await local.query("update customers set name = 'Again' where id = 'c5'");
    assert.equal((await good('useSpare')).complete, true);
    await same(local, live, spare);
    await spare.query("insert into orders (id, order_id, date, status, total_amount) values ('wo2', 'ORD-5002ONL', '2026-12-24', 'Pending', 5)");
    await good('onlineNow');
    assert.equal(await one(local, "select order_id from orders where id = 'wo2'"), 'ORD-5002ONL');
    await same(local, live, spare);

    // Entries on the spare stop the copy instead of vanishing.
    await live.query("insert into customers (id, name, phone) values ('own', 'Own', '2')");
    await good('onlineNow');
    assert.match((await first.status()).spare.last.error, /nayi entries/);
    assert.equal(await one(live, "select count(*)::int from customers where id = 'own'"), 1);
    assert.equal((await first.local('setSpare', url('live'))).code, 'ERP_FOUND');
    await good('setSpare', { ...url('live'), join: true });
    await same(local, live, spare);

    const { rows: open } = await spare.query("select relname from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'r' and (has_table_privilege('anon', c.oid, 'select') or not relrowsecurity)");
    assert.deepEqual(open, []);
  } finally {
    await Promise.all([live.end(), spare.end(), local.end()]);
  }
});
