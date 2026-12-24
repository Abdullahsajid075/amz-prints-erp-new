/**
 * Keeps ERP databases equal by moving only the rows that differ: syncTables makes one a
 * copy of another, mergeTables joins the changes of two that are both in use.
 *
 * Reading from Supabase uses up its egress quota, so the source is first asked for
 * one short signature per table, then for row versions of the tables that changed,
 * and only then for the changed rows. A photo inside a changed row is sent only if
 * the other side does not have it already.
 *
 * What was seen last time is remembered on this computer, per "link" (a pair of
 * databases). Postgres gives a row a new version number, xmin, on every write.
 */
const { UserError, BATCH, readShape, matchShape, cursorBatches, announceChange, q } = require('./sources');

const BIG = 4000;
const idOf = (pk, row = 't') => (pk.length === 1 ? `${row}.${q(pk[0])}::text` : `jsonb_build_array(${pk.map((col) => `${row}.${q(col)}`).join(', ')})::text`);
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

const slices = (list, size = 200) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** A row for comparing: long values, such as photos, are replaced by a checksum. */
const packedRows = ({ table, pk }) => `select ${idOf(pk)} as id, (
    select jsonb_object_agg(e.key, case when length(e.value::text) > ${BIG} then jsonb_build_object('$md5', md5(e.value::text)) else e.value end)
    from jsonb_each(to_jsonb(t)) e) as row
  from public.${q(table)} t where ${idOf(pk)} = any($1)`;

async function saveBase(local, entry, ids) {
  for (const part of slices(ids)) {
    await local.query('delete from erp_local.sync_base where table_name = $2 and id = any($1)', [part, entry.table]);
    await local.query(`insert into erp_local.sync_base select $2, p.id, p.row from (${packedRows(entry)}) p`, [part, entry.table]);
  }
}

async function copyColumns(source, target, { table, pk, cols }, changes) {
  if (!changes.length) return;
  const { rows: [{ patches }] } = await source.query(`
    select jsonb_agg(jsonb_build_object('id', x.id, 'patch',
      (select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(t)) e where x.cols ? e.key)))::text as patches
    from jsonb_to_recordset($1::jsonb) as x(id text, cols jsonb) join public.${q(table)} t on ${idOf(pk)} = x.id`,
  [JSON.stringify(changes)]);
  await target.query(`
    update public.${q(table)} t set ${cols.filter((col) => !pk.includes(col.name)).map((col) => `${q(col.name)} = n.${q(col.name)}`).join(', ')}
    from jsonb_to_recordset($1::jsonb) as x(id text, patch jsonb)
    join public.${q(table)} o on ${idOf(pk, 'o')} = x.id
    cross join lateral jsonb_populate_record(o, x.patch) n
    where t.ctid = o.ctid`, [patches]);
}

/**
 * Both sides are in use: this computer by the office, the online database by the website.
 * erp_local.sync_base holds every row as it was when both last agreed, so for each column it
 * is known which side changed it. If both did, this computer's value stays and the other is
 * noted in erp_local.sync_conflicts. Both clients must be inside a transaction.
 *
 * Repeating a round that was saved online but not here gives the same result.
 */
async function mergeTables({ local, remote, allowDeletes = false, onProgress = () => {} }) {
  const result = { toOnline: 0, toOffice: 0, conflicts: 0, created: [] };
  let shape = await readShape(local);
  let remoteShape = await readShape(remote);
  const names = (list) => JSON.stringify(list.map((entry) => [entry.table, entry.cols.map((col) => col.name).sort()]));
  await local.query('set local session_replication_role = replica');
  await remote.query('set local session_replication_role = replica');
  if (names(shape) !== names(remoteShape)) {
    if (!remoteShape.some((entry) => entry.table === 'orders')) throw new UserError('Online Supabase mein ERP ki tables nahi mili.');
    result.created = await matchShape(remote, shape);
    await matchShape(local, remoteShape);
    shape = await readShape(local);
    remoteShape = await readShape(remote);
  }
  const { rows: seen } = await local.query("select link, table_name, signature from erp_local.sync_tables where link in ('office', 'online')");
  const before = new Map(seen.map((row) => [`${row.link} ${row.table_name}`, row.signature]));
  const here = await signatures(local, shape);
  const there = await signatures(remote, remoteShape);
  const orders = [];

  for (const entry of shape) {
    const { table, pk } = entry;
    const localMoved = here.get(table) !== before.get(`office ${table}`);
    const remoteMoved = there.get(table) !== before.get(`online ${table}`);
    if (!localMoved && !remoteMoved) continue;
    onProgress(table, 0);
    if (!pk.length) {
      // Without a key rows cannot be matched. The website uses no such table, so the office's version counts.
      if (localMoved) {
        const { rows } = await local.query(`select coalesce(jsonb_agg(to_jsonb(t)), '[]')::text as data from public.${q(table)} t`);
        await remote.query(`delete from public.${q(table)}`);
        await remote.query(`insert into public.${q(table)} (${entry.cols.map((col) => q(col.name)).join(', ')})
          select ${entry.cols.map((col) => q(col.name)).join(', ')} from jsonb_populate_recordset(null::public.${q(table)}, $1::jsonb)`, [rows[0].data]);
      }
      await remember(local, 'office', table, [], here.get(table));
      await remember(local, 'online', table, [], (await signatures(remote, [entry])).get(table));
      continue;
    }

    const side = async (link, client, moved) => {
      const { rows } = await local.query('select id, version from erp_local.sync_rows where link = $1 and table_name = $2', [link, table]);
      const old = new Map(rows.map((row) => [row.id, row.version]));
      const now = moved ? new Map((await versions(client, entry)).map((row) => [row.id, row.version])) : old;
      const changed = moved ? [...now].filter(([id, version]) => old.get(id) !== version).map(([id]) => id) : [];
      const gone = moved ? [...old.keys()].filter((id) => !now.has(id)) : [];
      return { link, client, now, changed, gone, total: old.size };
    };
    const office = await side('office', local, localMoved);
    const online = await side('online', remote, remoteMoved);
    for (const { link, gone, total } of [office, online]) {
      if (!allowDeletes && gone.length > Math.max(20, total * 0.3)) {
        const error = new UserError(`${table}: ${link === 'online' ? 'online' : 'is computer par'} ${total} mein se ${gone.length} records mit chuke hain. Is liye milana rok diya gaya hai taake woh doosri jagah se bhi na mit jayen.`);
        error.code = 'MANY_DELETED';
        throw error;
      }
    }

    const ids = [...new Set([...office.changed, ...office.gone, ...online.changed, ...online.gone])];
    const written = { office: [], online: [] };
    for (const part of slices(ids)) {
      const { rows: [{ rows: remoteRows }] } = await remote.query(`select coalesce(jsonb_agg(to_jsonb(p)), '[]')::text as rows from (${packedRows(entry)}) p`, [part]);
      const { rows: plan } = await local.query(`
        with l as (${packedRows(entry)}), r as (select * from jsonb_to_recordset($2::jsonb) as x(id text, row jsonb)),
        b as (select id, row from erp_local.sync_base where table_name = $3 and id = any($1))
        select i.id, l.id is not null as here, r.id is not null as there, b.id is not null as known,
          l.row is distinct from b.row as "hereChanged", r.row is distinct from b.row as "thereChanged",
          c.*, r.row::text as "remoteRow"
        from unnest($1::text[]) i(id) left join l on l.id = i.id left join r on r.id = i.id left join b on b.id = i.id
        cross join lateral (
          select coalesce(jsonb_agg(key) filter (where winner = 'online'), '[]') as "toOffice",
            coalesce(jsonb_agg(key) filter (where winner <> 'online'), '[]') as "toOnline",
            coalesce(jsonb_agg(key) filter (where winner = 'both'), '[]') as clash
          from (select key, case
              -- Both sides hand out numbers, so the higher counter is the right one.
              when $3 = 'counters' and key = 'last_number' then case when (r.row ->> key)::numeric > (l.row ->> key)::numeric then 'online' else 'office' end
              when b.id is not null and l.row -> key = coalesce(b.row -> key, 'null') then 'online'
              when b.id is not null and r.row -> key = coalesce(b.row -> key, 'null') then 'office'
              else 'both' end as winner
            from jsonb_object_keys(l.row) key where l.row -> key is distinct from r.row -> key) w
        ) c`, [part, remoteRows, table]);

      const add = { office: [], online: [] };
      const drop = { office: [], online: [] };
      const patch = { office: [], online: [] };
      for (const row of plan) {
        if (row.here && row.there) {
          if (row.toOffice.length) patch.office.push({ id: row.id, cols: row.toOffice });
          if (row.toOnline.length) patch.online.push({ id: row.id, cols: row.toOnline });
          if (row.clash.length) {
            await local.query('insert into erp_local.sync_conflicts (table_name, id, columns, online_row) values ($1, $2, $3, $4)',
              [table, row.id, JSON.stringify(row.clash), row.remoteRow]);
            result.conflicts += 1;
          }
        } else if (row.here) {
          // Missing online: new here, or deleted online. An edit made here since then outweighs the deletion.
          (row.known && !row.hereChanged ? drop.office : add.online).push(row.id);
        } else if (row.there) {
          (row.known && !row.thereChanged ? drop.online : add.office).push(row.id);
        }
      }
      for (const [name, target, source] of [['office', local, remote], ['online', remote, local]]) {
        if (drop[name].length) await target.query(`delete from public.${q(table)} t where ${idOf(pk)} = any($1)`, [drop[name]]);
        for (const some of slices(add[name], BATCH)) await sendRows(source, target, entry, some);
        for (const some of slices(patch[name], BATCH)) await copyColumns(source, target, entry, some);
        written[name].push(...drop[name], ...add[name], ...patch[name].map((row) => row.id));
      }
      await saveBase(local, entry, part);
      onProgress(table, part.length);
    }

    for (const one of [office, online]) {
      const mine = written[one.link];
      if (mine.length) {
        mine.forEach((id) => one.now.delete(id));
        const { rows } = await one.client.query(`select ${idOf(pk)} as id, t.xmin::text as version from public.${q(table)} t where ${idOf(pk)} = any($1)`, [mine]);
        rows.forEach((row) => one.now.set(row.id, row.version));
      }
      const signature = mine.length ? (await signatures(one.client, [entry])).get(table) : (one === office ? here : there).get(table);
      await remember(local, one.link, table, [...one.now].map(([id, version]) => ({ id, version })), signature);
    }
    result.toOffice += written.office.length;
    result.toOnline += written.online.length;
    if (table === 'orders') orders.push(...ids);
  }
  if (result.toOffice) await announceChange(local, orders);
  if (result.toOnline) await announceChange(remote, orders);
  if (result.created.length) await remote.query("notify pgrst, 'reload schema'");
  return result;
}

/** Records that both sides are equal right now, so the first merge has nothing to compare. */
async function rememberEqual(local, remote) {
  await rememberAll(local, local, 'office');
  await rememberAll(remote, local, 'online');
  await local.query('delete from erp_local.sync_base');
  for (const entry of await readShape(local)) {
    if (entry.pk.length) await saveBase(local, entry, (await versions(local, entry)).map((row) => row.id));
  }
}

/** The next merge then compares everything: rows of both sides are kept, and where a row differs this computer's wins. */
async function forgetMerge(local) {
  await forget(local, 'office');
  await forget(local, 'online');
  await local.query('delete from erp_local.sync_base');
}

module.exports = { syncTables, mergeTables, rememberEqual, forget, forgetMerge, fingerprint };
