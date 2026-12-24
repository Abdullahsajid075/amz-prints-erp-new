/**
 * Backup to a second Supabase project. Only rows that changed are sent, and only
 * towards Supabase, so it uses almost none of that project's egress quota.
 *
 * Everything goes in its own "erp_backup" schema. Supabase does not publish that
 * schema on its web API, and nothing else in the project is touched.
 */
const { BATCH, UserError, readShape, q } = require('./sources');

const REMOTE_SCHEMA = `
  create schema if not exists erp_backup;
  revoke all on schema erp_backup from public;
  create table if not exists erp_backup.meta (
    singleton boolean primary key default true check (singleton),
    install_id text not null, computer text not null default '',
    shape jsonb not null, last_backup_at timestamptz not null default now()
  );
  create table if not exists erp_backup.rows (
    table_name text not null, id text not null, data jsonb not null,
    saved_at timestamptz not null default now(), deleted_at timestamptz,
    primary key (table_name, id)
  );
  alter table erp_backup.meta enable row level security;
  alter table erp_backup.rows enable row level security;
`;

async function backupOwner(remote) {
  const { rows } = await remote.query("select to_regclass('erp_backup.meta') is not null as found");
  if (!rows[0].found) return null;
  const { rows: [meta] } = await remote.query('select install_id, computer, last_backup_at from erp_backup.meta');
  return meta || null;
}

/**
 * Makes the backup this computer's. Refuses to write over another computer's
 * backup unless the person chose to replace it. Rows already there are marked
 * deleted; the full push that follows brings back every row that still exists.
 */
async function claimBackup(remote, { installId, computer, takeOver }) {
  const owner = await backupOwner(remote);
  if (owner && owner.install_id !== installId && !takeOver) {
    const error = new UserError('Is Supabase mein kisi aur computer ka ERP backup pehle se mojood hai.');
    error.code = 'OTHER_BACKUP';
    error.owner = owner;
    throw error;
  }
  await remote.query(REMOTE_SCHEMA);
  await remote.query(`insert into erp_backup.meta (install_id, computer, shape) values ($1, $2, '[]')
    on conflict (singleton) do update set install_id = excluded.install_id, computer = excluded.computer`,
  [installId, computer]);
  await remote.query('update erp_backup.rows set deleted_at = now() where deleted_at is null');
}

/** One transaction on both sides: the backup is always a complete copy of one moment, never half of one. */
async function pushBackup(pool, remote, { installId, computer = '', claim = false, takeOver = false }) {
  const local = await pool.connect();
  const result = { sent: 0, removed: 0, skipped: [] };
  try {
    await local.query('begin isolation level repeatable read');
    await remote.query('begin');
    if (claim) {
      await claimBackup(remote, { installId, computer, takeOver });
      await local.query('delete from erp_local.backup_state');
    } else {
      const owner = await backupOwner(remote);
      if (!owner || owner.install_id !== installId) {
        throw new UserError('Backup ab kisi aur computer ke naam hai, is liye yahan se rok diya gaya hai.');
      }
    }
    const shape = await readShape(local);
    for (const { table, pk } of shape) {
      if (!pk.length) { result.skipped.push(table); continue; }
      const id = pk.length === 1 ? `t.${q(pk[0])}::text` : `jsonb_build_array(${pk.map((col) => `t.${q(col)}`).join(', ')})::text`;
      const current = `select ${id} as id, md5(to_jsonb(t)::text) as hash from public.${q(table)} t`;
      const { rows: changed } = await local.query(`
        select c.id, c.hash from (${current}) c
        left join erp_local.backup_state s on s.table_name = $1 and s.id = c.id
        where s.hash is distinct from c.hash order by c.id`, [table]);
      for (let i = 0; i < changed.length; i += BATCH) {
        const part = changed.slice(i, i + BATCH);
        const { rows: [{ data }] } = await local.query(`
          select jsonb_agg(jsonb_build_object('id', ${id}, 'data', to_jsonb(t)))::text as data
          from public.${q(table)} t where ${id} = any($1)`, [part.map((row) => row.id)]);
        await remote.query(`
          insert into erp_backup.rows (table_name, id, data)
          select $1, x.id, x.data from jsonb_to_recordset($2::jsonb) as x(id text, data jsonb)
          on conflict (table_name, id) do update set data = excluded.data, saved_at = now(), deleted_at = null`, [table, data]);
        await local.query(`
          insert into erp_local.backup_state (table_name, id, hash)
          select $1, * from unnest($2::text[], $3::text[])
          on conflict (table_name, id) do update set hash = excluded.hash`,
        [table, part.map((row) => row.id), part.map((row) => row.hash)]);
        result.sent += part.length;
      }
    }
    // Rows deleted here are only marked there, so a mistaken delete can still be found.
    for (const { table, pk } of [...shape, ...await goneTables(local, shape)]) {
      if (pk && !pk.length) continue;
      const id = pk && (pk.length === 1 ? `t.${q(pk[0])}::text` : `jsonb_build_array(${pk.map((col) => `t.${q(col)}`).join(', ')})::text`);
      const { rows: gone } = await local.query(`select s.id from erp_local.backup_state s where s.table_name = $1
        ${pk ? `and not exists (select 1 from public.${q(table)} t where ${id} = s.id)` : ''}`, [table]);
      if (!gone.length) continue;
      const ids = gone.map((row) => row.id);
      await remote.query('update erp_backup.rows set deleted_at = now() where table_name = $1 and id = any($2) and deleted_at is null', [table, ids]);
      await local.query('delete from erp_local.backup_state where table_name = $1 and id = any($2)', [table, ids]);
      result.removed += ids.length;
    }
    await remote.query('update erp_backup.meta set shape = $1, last_backup_at = now()', [JSON.stringify(shape)]);
    // Remote first. If the local commit is then lost, the next run only sends the same rows again.
    await remote.query('commit');
    await local.query('commit');
  } catch (error) {
    await remote.query('rollback').catch(() => {});
    await local.query('rollback').catch(() => {});
    throw error;
  } finally {
    local.release();
  }
  return result;
}

async function goneTables(local, shape) {
  const { rows } = await local.query('select distinct table_name as "table" from erp_local.backup_state');
  return rows.filter((row) => !shape.some((entry) => entry.table === row.table));
}

module.exports = { backupOwner, pushBackup };
