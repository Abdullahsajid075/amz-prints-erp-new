/**
 * The three places ERP data can come from: another Postgres (the online Supabase),
 * the cloud backup, and a backup file. Rows travel as JSON text made and read by
 * Postgres itself, so amounts and times are never rounded by JavaScript.
 */
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const zlib = require('node:zlib');
const pg = require('pg');

const BATCH = 50;
/** Rebuilt by the database itself, so neither copied nor backed up. */
const DERIVED = ['erp_order_revision', 'erp_order_changes'];
const CA_FILE = path.join(__dirname, 'supabase-ca.crt');
const q = (name) => `"${String(name).replace(/"/g, '""')}"`;

class UserError extends Error {}

/** Accepts what the Supabase "Connect" window shows, with or without the password filled in. */
function parseConnection(text, password) {
  const raw = String(text || '').trim().replace(/^["']|["']$/g, '');
  const match = raw.match(/^postgres(?:ql)?:\/\/([^:@/\s]+)(?::(.*))?@([^@/:\s]+)(?::(\d+))?\/([^?\s]+)(?:\?\S*)?$/i);
  if (!match) throw new UserError('Connection string sahi nahi. Yeh "postgresql://" se shuru honi chahiye.');
  const [, user, inside, host, port, database] = match;
  const typed = String(password || '');
  let secret = typed;
  if (!typed && inside && !/^\[.*\]$/.test(inside)) {
    try { secret = decodeURIComponent(inside); } catch { secret = inside; }
  }
  if (!secret) throw new UserError('Database password bhi likhein.');
  if (/^db\..+\.supabase\.co$/i.test(host)) {
    throw new UserError('Yeh "Direct connection" hai jo aksar internet par nahi chalti. Supabase ke Connect window se "Session pooler" wali string lein.');
  }
  const pooler = /\.pooler\.supabase\.com$/i.test(host);
  return {
    host,
    // 6543 is the transaction pooler; the session pooler is on 5432 of the same host.
    port: pooler ? 5432 : Number(port || 5432),
    user: decodeURIComponent(user),
    password: secret,
    database,
    ssl: pooler ? { ca: fs.readFileSync(CA_FILE, 'utf8') } : undefined,
    connectionTimeoutMillis: 20000,
    keepAlive: true,
    options: pooler ? undefined : '-c timezone=UTC',
  };
}

function toUrl(c) {
  return `postgresql://${encodeURIComponent(c.user)}:${encodeURIComponent(c.password)}@${c.host}:${c.port}/${c.database}`;
}

function explain(error) {
  if (error instanceof UserError) return error.message;
  const text = String(error?.message || error);
  if (/password authentication|SASL|Wrong password/i.test(text)) return 'Database password ghalat hai.';
  if (/tenant or user not found/i.test(text)) return 'Supabase project nahi mila. Connection string dobara copy karein.';
  if (/restricted|quota/i.test(text)) return `Supabase ne yeh project roka hua hai: ${text}`;
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|timeout/i.test(text)) return `Supabase tak connection nahi ho saka. Internet check karein. (${text})`;
  return text;
}

async function connect(settings) {
  const client = new pg.Client(settings);
  client.on('error', (error) => console.error('remote database connection', error.message));
  await client.connect();
  await client.query('set timezone to UTC');
  // Supabase stops a statement after 2 minutes, which a slow office connection can need for a batch of photos.
  await client.query('set statement_timeout to 0');
  return client;
}

async function readShape(client) {
  const { rows } = await client.query(`
    select c.relname as "table",
      (select json_agg(json_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod)) order by a.attnum)
         from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '') as cols,
      coalesce((select json_agg(a.attname order by k.position)
         from pg_index i cross join lateral unnest(i.indkey) with ordinality k(attnum, position)
         join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
        where i.indrelid = c.oid and i.indisprimary), '[]') as pk
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> all($1)
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
    order by c.relname`, [DERIVED]);
  return rows;
}

async function* cursorBatches(client, sql, params = []) {
  await client.query(`declare erp_copy no scroll cursor for ${sql}`, params);
  try {
    for (;;) {
      const { rows } = await client.query(`fetch ${BATCH} from erp_copy`);
      if (!rows.length) return;
      yield { count: rows.length, json: `[${rows.map((row) => row.data).join(',')}]` };
    }
  } finally {
    await client.query('close erp_copy').catch(() => {});
  }
}

/** One read-only snapshot, so tables copied one after another still agree with each other. */
async function postgresSource(client) {
  await client.query('begin isolation level repeatable read read only');
  return {
    shape: () => readShape(client),
    batches: (table) => cursorBatches(client, `select to_jsonb(t)::text as data from public.${q(table)} t`),
    close: () => client.query('rollback').catch(() => {}),
  };
}

async function cloudSource(client) {
  const { rows } = await client.query("select to_regclass('erp_backup.meta') is not null as found");
  if (!rows[0].found) throw new UserError('Is Supabase project mein ERP ka koi backup nahi mila.');
  await client.query('begin isolation level repeatable read read only');
  const { rows: [meta] } = await client.query('select shape from erp_backup.meta');
  if (!meta) throw new UserError('Is Supabase project mein ERP ka koi mukammal backup nahi mila.');
  return {
    shape: async () => meta.shape,
    batches: (table) => cursorBatches(client,
      `select data::text as data from erp_backup.rows where table_name = ${pg.escapeLiteral(table)} and deleted_at is null`),
    close: () => client.query('rollback').catch(() => {}),
  };
}

/** File layout: the shape, then "table<TAB>rows" lines, then a last line that proves the file is whole. */
async function writeFile(source, file) {
  const temporary = `${file}.part`;
  const gzip = zlib.createGzip();
  const out = fs.createWriteStream(temporary, { mode: 0o600 });
  const finished = new Promise((resolve, reject) => {
    out.once('finish', resolve).once('error', reject);
    gzip.once('error', reject);
  });
  finished.catch(() => {});
  gzip.pipe(out);
  const write = async (line) => {
    if (!gzip.write(`${line}\n`)) await Promise.race([new Promise((resolve) => { gzip.once('drain', resolve); }), finished]);
  };
  const shape = await source.shape();
  await write(JSON.stringify(shape));
  let rows = 0;
  for (const { table } of shape) {
    for await (const batch of source.batches(table)) {
      await write(`${table}\t${batch.json}`);
      rows += batch.count;
    }
  }
  await write(`#end\t${rows}`);
  gzip.end();
  await finished;
  fs.renameSync(temporary, file);
  return rows;
}

async function* fileLines(file) {
  const input = fs.createReadStream(file).pipe(zlib.createGunzip());
  yield* readline.createInterface({ input, crlfDelay: Infinity });
}

async function fileSource(file) {
  let shape;
  let last = '';
  try {
    for await (const line of fileLines(file)) {
      if (!shape) shape = JSON.parse(line);
      last = line.slice(0, 40);
    }
  } catch { last = ''; }
  if (!shape || !last.startsWith('#end\t')) throw new UserError('Yeh backup file kharab ya adhoori hai.');
  return {
    shape: async () => shape,
    async* batches(table) {
      for await (const line of fileLines(file)) {
        const tab = line.indexOf('\t');
        if (tab > 0 && line.slice(0, tab) === table) yield { json: line.slice(tab + 1) };
      }
    },
    close: async () => {},
  };
}

/** Everything the source has must fit here, including columns that only the live database has. Returns the tables it added. */
async function matchShape(client, shape) {
  const created = [];
  const local = new Map((await readShape(client)).map((entry) => [entry.table, new Set(entry.cols.map((col) => col.name))]));
  const typeOf = async (type) => {
    const { rows } = await client.query('select to_regtype($1) is not null as known', [type.replace(/\(.*\)/, '')]);
    return rows[0].known ? type : 'text';
  };
  for (const { table, cols, pk } of shape) {
    const have = local.get(table);
    if (!have) {
      const parts = [];
      for (const col of cols) parts.push(`${q(col.name)} ${await typeOf(col.type)}`);
      if (pk.length) parts.push(`primary key (${pk.map(q).join(', ')})`);
      await client.query(`create table public.${q(table)} (${parts.join(', ')})`);
      created.push(table);
    } else {
      for (const col of cols) {
        if (!have.has(col.name)) await client.query(`alter table public.${q(table)} add column ${q(col.name)} ${await typeOf(col.type)}`);
      }
    }
  }
  return created;
}

/** Open ERP screens compare this number to decide whether to reload. */
async function announceChange(client, orderIds = null) {
  await client.query('update public.erp_order_revision set revision = revision + 1');
  // Deleted orders are listed too, so screens remove them.
  await client.query(`insert into public.erp_order_changes
    select changed.id, (select revision from public.erp_order_revision)
    from (${orderIds ? 'select distinct unnest($1::text[])' : 'select id from public.orders'}) as changed(id)
    on conflict (order_id) do update set revision = excluded.revision`, orderIds ? [orderIds] : []);
}

/**
 * Fills an ERP database with the source's data, replacing what is there.
 * The caller opens and ends the transaction, so either everything changes or nothing.
 */
async function fill(client, source, onProgress) {
  const shape = (await source.shape()).filter((entry) => !DERIVED.includes(entry.table));
  if (!shape.some((entry) => entry.table === 'orders') || !shape.some((entry) => entry.table === 'customers')) {
    throw new UserError('Is database mein ERP ka data nahi mila (orders aur customers ki tables nahi hain).');
  }
  const counts = {};
  const warnings = [];
  await client.query('set local session_replication_role = replica');
  await matchShape(client, shape);
  // An index the live database may never have been given must not block the copy.
  const { rows: indexes } = await client.query(`
    select i.indexrelid::regclass::text as name, pg_get_indexdef(i.indexrelid) as sql from pg_index i
    join pg_class c on c.oid = i.indrelid
    where c.relnamespace = 'public'::regnamespace and i.indisunique and not i.indisprimary
      and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)`);
  for (const index of indexes) await client.query(`drop index ${index.name}`);
  for (const { table } of await readShape(client)) await client.query(`delete from public.${q(table)}`);
  for (const { table, cols } of shape) {
    const names = cols.map((col) => q(col.name)).join(', ');
    counts[table] = 0;
    onProgress(table, 0);
    for await (const batch of source.batches(table)) {
      const { rowCount } = await client.query(
        `insert into public.${q(table)} (${names}) select ${names} from jsonb_populate_recordset(null::public.${q(table)}, $1::jsonb)`,
        [batch.json],
      );
      if (batch.count != null && rowCount !== batch.count) throw new Error(`${table}: ${batch.count} rows sent, ${rowCount} saved`);
      counts[table] += rowCount;
      onProgress(table, counts[table]);
    }
  }
  for (const [i, index] of indexes.entries()) {
    await client.query(`savepoint index_${i}`);
    try {
      await client.query(index.sql);
    } catch (error) {
      await client.query(`rollback to savepoint index_${i}`);
      warnings.push(`${index.name}: ${error.message}`);
    }
  }
  await announceChange(client);
  await client.query("notify pgrst, 'reload schema'");
  return { counts, warnings };
}

async function replaceAll(pool, source, onProgress = () => {}) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await fill(client, source, onProgress);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  BATCH, UserError, parseConnection, toUrl, explain, connect, readShape,
  postgresSource, cloudSource, fileSource, writeFile, replaceAll, fill, q,
  matchShape, cursorBatches, announceChange,
};
