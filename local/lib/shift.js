/** Turns an empty Supabase project into the online ERP's database, with all data of this computer. */
const fs = require('node:fs');
const path = require('node:path');
const { API_DIR } = require('./config');
const { schemaFiles } = require('./database');
const { UserError, fill, q } = require('./sources');

/** Only the ERP server's secret key may use these tables, never the public key. */
async function lockDown(remote) {
  await remote.query(`
    do $$ declare item regclass; begin
      for item in select c.oid::regclass from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
        execute format('alter table %s enable row level security', item);
      end loop;
    end $$;
    grant usage on schema public to service_role;
    revoke all on all tables in schema public from public, anon, authenticated;
    revoke all on all sequences in schema public from public, anon, authenticated;
    revoke all on all functions in schema public from public, anon, authenticated;
    grant all on all tables in schema public to service_role;
    grant all on all sequences in schema public to service_role;
    grant execute on all functions in schema public to service_role;
  `);
}

/** The same for tables that a sync has just added to a project already in use; its other tables stay as they are. */
async function lockTables(remote, tables) {
  for (const table of tables) {
    await remote.query(`alter table public.${q(table)} enable row level security;
      revoke all on public.${q(table)} from public, anon, authenticated;
      grant all on public.${q(table)} to service_role`);
  }
}

async function shiftOnline(remote, source, onProgress = () => {}) {
  // Never over existing tables: they could be another app, or an online ERP already in use.
  const { rows: [{ used }] } = await remote.query(`select exists (
    select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
      and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
  ) as used`);
  if (used) throw new UserError('Is Supabase project mein pehle se tables mojood hain. Shift ke liye naya khali project banayein.');
  try {
    await remote.query('begin');
    for (const name of schemaFiles()) {
      onProgress(name, 0);
      // The files open and close their own transactions; here all of them belong to one.
      await remote.query(fs.readFileSync(path.join(API_DIR, name), 'utf8').replace(/^(begin|commit);\s*$/gim, ''));
    }
    const result = await fill(remote, source, onProgress);
    await lockDown(remote);
    for (const [table, count] of Object.entries(result.counts)) {
      const { rows: [{ n }] } = await remote.query(`select count(*)::int as n from public.${q(table)}`);
      if (n !== count) throw new Error(`${table}: ${count} rows sent, ${n} found`);
    }
    await remote.query('commit');
    return result;
  } catch (error) {
    await remote.query('rollback').catch(() => {});
    throw error;
  }
}

module.exports = { shiftOnline, lockTables };
