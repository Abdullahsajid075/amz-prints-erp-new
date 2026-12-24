/**
 * Makes one ERP database equal to another by moving only the rows that differ.
 *
 * Reading from Supabase uses up its egress quota, so the source is first asked for
 * one short signature per table, then for row versions of the tables that changed,
 * and only then for the changed rows. A photo inside a changed row is sent only if
 * the other side does not have it already.
 *
 * What was seen last time is remembered on this computer, per "link" (a pair of
 * databases). Postgres gives a row a new version number, xmin, on every write.
 */
const { BATCH, readShape, matchShape, cursorBatches, announceChange, q } = require('./sources');

const BIG = 4000;
const idOf = (pk) => (pk.length === 1 ? `t.${q(pk[0])}::text` : `jsonb_build_array(${pk.map((col) => `t.${q(col)}`).join(', ')})::text`);
const keyOf = ({ pk }) => (pk.length ? idOf(pk) : 't.ctid::text');
const literal = (text) => `'${String(text).replace(/'/g, "''")}'`;

async function signatures(client, shape) {
  if (!shape.length) return new Map();
  const parts = shape.map((entry) => `select ${literal(entry.table)} as name,
    md5(coalesce(string_agg(${keyOf(entry)} || ':' || t.xmin::text, ',' order by ${keyOf(entry)} collate "C"), '')) as signature
    from public.${q(entry.table)} t`);
  const { rows } = await client.query(parts.join(' union all '));
  return new Map(rows.map((row) => [row.name, row.signature]));
}

/** One value for the whole database: it changes when anybody writes anything. */
async function fingerprint(client) {
  const all = await signatures(client, await readShape(client));
  return [...all].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, value]) => `${name}=${value}`).join(';');
}

const versions = async (client, entry) => (await client.query(
  `select ${keyOf(entry)} as id, t.xmin::text as version from public.${q(entry.table)} t`)).rows;

async function remember(state, link, table, rows, signature) {
  await state.query('delete from erp_local.sync_rows where link = $1 and table_name = $2', [link, table]);
  await state.query('insert into erp_local.sync_rows select $1, $2, * from unnest($3::text[], $4::text[])',
    [link, table, rows.map((row) => row.id), rows.map((row) => row.version)]);
  await state.query(`insert into erp_local.sync_tables values ($1, $2, $3)
    on conflict (link, table_name) do update set signature = excluded.signature`, [link, table, signature]);
}

async function forget(state, link) {
  await state.query('delete from erp_local.sync_rows where link = $1', [link]);
  await state.query('delete from erp_local.sync_tables where link = $1', [link]);
}

/** Records that both sides are equal right now, without moving any rows. */
async function rememberAll(client, state, link) {
  await forget(state, link);
  const shape = await readShape(client);
  const current = await signatures(client, shape);
  for (const entry of shape) await remember(state, link, entry.table, await versions(client, entry), current.get(entry.table));
}

async function sendRows(source, target, { table, cols, pk }, ids) {
  const id = idOf(pk);
  const names = cols.map((col) => q(col.name)).join(', ');
  const others = cols.filter((col) => !pk.includes(col.name)).map((col) => `${q(col.name)} = excluded.${q(col.name)}`);
  const upsert = `on conflict (${pk.map(q).join(', ')}) do ${others.length ? `update set ${others.join(', ')}` : 'nothing'}`;
  const populate = (rows) => `insert into public.${q(table)} (${names}) select ${names}
    from jsonb_populate_recordset(null::public.${q(table)}, ${rows}) ${upsert}`;

  const { rows: [{ packed }] } = await source.query(`
    select coalesce(jsonb_agg(jsonb_build_object('id', ${id},
      'data', (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(t)) e where length(e.value::text) <= ${BIG}),
      'big', (select jsonb_object_agg(e.key, md5(e.value::text)) from jsonb_each(to_jsonb(t)) e where length(e.value::text) > ${BIG})
    )), '[]')::text as packed from public.${q(table)} t where ${id} = any($1)`, [ids]);
  const { rows: missing } = await target.query(`
    select x.id from jsonb_to_recordset($1::jsonb) as x(id text, big jsonb)
    left join public.${q(table)} t on ${id} = x.id
    where jsonb_typeof(x.big) = 'object'
      and exists (select 1 from jsonb_each_text(x.big) b where md5((to_jsonb(t) -> b.key)::text) is distinct from b.value)`, [packed]);
  const whole = missing.map((row) => row.id);
  const { rows: [{ rest }] } = await target.query(`
    select coalesce(jsonb_agg(x.data || case when jsonb_typeof(x.big) = 'object'
      then (select jsonb_object_agg(b.key, to_jsonb(t) -> b.key) from jsonb_each(x.big) b) else '{}' end), '[]')::text as rest
    from jsonb_to_recordset($1::jsonb) as x(id text, data jsonb, big jsonb)
    left join public.${q(table)} t on ${id} = x.id where x.id <> all($2)`, [packed, whole]);
  await target.query(populate('$1::jsonb'), [rest]);
  if (whole.length) {
    const { rows: [{ full }] } = await source.query(
      `select coalesce(jsonb_agg(to_jsonb(t)), '[]')::text as full from public.${q(table)} t where ${id} = any($1)`, [whole]);
    await target.query(populate('$1::jsonb'), [full]);
  }
}

/** Both clients must be inside a transaction; `state` is this computer's database, which may be one of the two. */
async function syncTables({ source, target, state, link, onProgress = () => {} }) {
  const shape = await readShape(source);
  const now = await signatures(source, shape);
  const { rows: seen } = await state.query('select table_name, signature from erp_local.sync_tables where link = $1', [link]);
  const before = new Map(seen.map((row) => [row.table_name, row.signature]));
  const todo = shape.filter((entry) => now.get(entry.table) !== before.get(entry.table));
  const result = { sent: 0, removed: 0, created: [] };
  if (!todo.length) return result;

  await target.query('set local session_replication_role = replica');
  result.created = await matchShape(target, todo);
  let orders = [];
  for (const entry of todo) {
    const { table, cols, pk } = entry;
    onProgress(table, 0);
    const rows = await versions(source, entry);
    if (!pk.length) {
      const names = cols.map((col) => q(col.name)).join(', ');
      await target.query(`delete from public.${q(table)}`);
      for await (const batch of cursorBatches(source, `select to_jsonb(t)::text as data from public.${q(table)} t`)) {
        await target.query(`insert into public.${q(table)} (${names}) select ${names} from jsonb_populate_recordset(null::public.${q(table)}, $1::jsonb)`, [batch.json]);
        result.sent += batch.count;
      }
      await remember(state, link, table, rows, now.get(table));
      continue;
    }
    const id = idOf(pk);
    const { rows: known } = await state.query('select id, version from erp_local.sync_rows where link = $1 and table_name = $2', [link, table]);
    const old = new Map(known.map((row) => [row.id, row.version]));
    const { rows: there } = await target.query(`select ${id} as id from public.${q(table)} t`);
    const present = new Set(there.map((row) => row.id));
    const changed = rows.filter((row) => !present.has(row.id) || (old.has(row.id) && old.get(row.id) !== row.version)).map((row) => row.id);
    // Rows both sides have but never compared before, as on the first run.
    const unknown = rows.filter((row) => present.has(row.id) && !old.has(row.id)).map((row) => row.id);
    if (unknown.length) {
      const hashes = `select ${id} as id, md5(to_jsonb(t)::text) as hash from public.${q(table)} t where ${id} = any($1)`;
      const mine = new Map((await target.query(hashes, [unknown])).rows.map((row) => [row.id, row.hash]));
      for (const row of (await source.query(hashes, [unknown])).rows) if (mine.get(row.id) !== row.hash) changed.push(row.id);
    }
    const ids = new Set(rows.map((row) => row.id));
    const gone = [...present].filter((one) => !ids.has(one));
    // Deleted first: a new row may reuse a number that has to be unique.
    if (gone.length) await target.query(`delete from public.${q(table)} t where ${id} = any($1)`, [gone]);
    for (let i = 0; i < changed.length; i += BATCH) {
      await sendRows(source, target, entry, changed.slice(i, i + BATCH));
      onProgress(table, Math.min(i + BATCH, changed.length));
    }
    await remember(state, link, table, rows, now.get(table));
    if (table === 'orders') orders = [...changed, ...gone];
    result.sent += changed.length;
    result.removed += gone.length;
  }
  if (result.sent || result.removed) {
    await announceChange(target, orders);
    await target.query("notify pgrst, 'reload schema'");
  }
  return result;
}

module.exports = { syncTables, rememberAll, forget, fingerprint };
