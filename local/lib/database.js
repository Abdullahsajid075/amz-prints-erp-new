/** Runs the bundled PostgreSQL and PostgREST. PostgREST gives the ERP API the same interface Supabase does. */
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { createHash, createHmac } = require('node:crypto');
const { promisify } = require('node:util');
const pg = require('pg');
const { ROOT, API_DIR, DATA_DIR } = require('./config');

const run = promisify(execFile);
const exe = process.platform === 'win32' ? '.exe' : '';
const RUNTIME = process.env.AMZ_ERP_RUNTIME || path.join(ROOT, 'runtime');
const PG_BIN = path.join(RUNTIME, 'postgres', 'bin');
const CLUSTER = path.join(DATA_DIR, 'database');

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer().once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function startPostgres(config) {
  if (!fs.existsSync(path.join(CLUSTER, 'PG_VERSION'))) {
    // An interrupted first start leaves a cluster without PG_VERSION in the temporary folder only.
    const fresh = `${CLUSTER}.new`;
    fs.rmSync(fresh, { recursive: true, force: true });
    const passwordFile = path.join(DATA_DIR, 'first-start.tmp');
    fs.writeFileSync(passwordFile, config.databasePassword, { mode: 0o600 });
    try {
      await run(path.join(PG_BIN, `initdb${exe}`), [
        '-D', fresh, '-U', 'postgres', '-E', 'UTF8',
        '--locale-provider=builtin', '--builtin-locale=C.UTF-8', '--locale=C',
        '--auth=scram-sha-256', `--pwfile=${passwordFile}`,
      ], { windowsHide: true });
    } finally {
      fs.rmSync(passwordFile, { force: true });
    }
    fs.renameSync(fresh, CLUSTER);
  }
  // Left over when the ERP was killed but its database kept running.
  await stopPostgres();
  const port = await freePort();
  const options = `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories= -c timezone=UTC -c max_connections=40`;
  await new Promise((resolve, reject) => {
    // stdio must be ignored: the database inherits it and would keep a pipe open for ever.
    const child = spawn(path.join(PG_BIN, `pg_ctl${exe}`), [
      'start', '-D', CLUSTER, '-l', path.join(DATA_DIR, 'database.log'), '-w', '-t', '120', '-o', options,
    ], { stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolve()
      : reject(new Error(`The database did not start. See ${path.join(DATA_DIR, 'database.log')}`))));
  });
  return port;
}

async function stopPostgres() {
  if (!fs.existsSync(path.join(CLUSTER, 'postmaster.pid'))) return;
  await run(path.join(PG_BIN, `pg_ctl${exe}`), ['stop', '-D', CLUSTER, '-m', 'fast', '-w', '-t', '60'], { windowsHide: true })
    .catch(() => { /* a stale pid file after a power cut; starting clears it */ });
}

function localPool(config, port) {
  const pool = new pg.Pool({
    host: '127.0.0.1', port, user: 'postgres', password: config.databasePassword, database: 'postgres', max: 5,
    options: '-c timezone=UTC',
  });
  pool.on('error', (error) => console.error('local database connection', error.message));
  return pool;
}

function schemaFiles() {
  const migrations = fs.readdirSync(path.join(API_DIR, 'migrations')).filter((name) => name.endsWith('.sql')).sort();
  return ['schema.sql', ...migrations.map((name) => `migrations/${name}`)];
}

/** The roles Supabase provides, then the repository's own schema files, each run once per content. */
async function applySchema(pool, config) {
  const client = await pool.connect();
  try {
    await client.query(`
      do $$ begin
        if to_regrole('anon') is null then create role anon nologin; end if;
        if to_regrole('authenticated') is null then create role authenticated nologin; end if;
        if to_regrole('service_role') is null then create role service_role nologin bypassrls; end if;
        if to_regrole('authenticator') is null then create role authenticator login noinherit; end if;
      end $$;
      grant anon, authenticated, service_role to authenticator;
      grant usage on schema public to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to service_role;
      alter default privileges in schema public grant all on sequences to service_role;
      alter default privileges in schema public grant execute on functions to service_role;
      create schema if not exists erp_local;
      create table if not exists erp_local.schema_files (name text primary key, hash text not null);
      create table if not exists erp_local.backup_state (
        table_name text, id text, hash text not null, primary key (table_name, id)
      );
      create table if not exists erp_local.sync_rows (
        link text, table_name text, id text, version text not null, primary key (link, table_name, id)
      );
      create table if not exists erp_local.sync_tables (
        link text, table_name text, signature text not null, primary key (link, table_name)
      );
      create table if not exists erp_local.sync_base (
        table_name text, id text, row jsonb not null, primary key (table_name, id)
      );
      create table if not exists erp_local.sync_conflicts (
        at timestamptz not null default now(), table_name text not null, id text not null, columns jsonb not null, online_row jsonb
      );
    `);
    await client.query(`alter role authenticator password ${client.escapeLiteral(config.databasePassword)}`);
    const files = schemaFiles();
    const { rows } = await client.query('select name, hash from erp_local.schema_files');
    const done = new Map(rows.map((row) => [row.name, row.hash]));
    const fresh = done.size === 0;
    for (const name of files) {
      const sql = fs.readFileSync(path.join(API_DIR, name), 'utf8');
      const hash = createHash('sha256').update(sql).digest('hex');
      if (done.get(name) === hash) continue;
      await client.query(sql);
      await client.query(`insert into erp_local.schema_files values ($1, $2)
        on conflict (name) do update set hash = excluded.hash`, [name, hash]);
    }
    // schema.sql seeds an admin with a published password. Setup creates the real one.
    if (fresh) await client.query("delete from public.users where id = 'user_admin'");
  } finally {
    client.release();
  }
}

function serviceKey(config) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ role: 'service_role' })}`;
  return `${body}.${createHmac('sha256', config.jwtSecret).update(body).digest('base64url')}`;
}

async function startPostgrest(config, databasePort) {
  const port = await freePort();
  const state = { port, stopping: false, child: null };
  const launch = () => {
    const child = spawn(path.join(RUNTIME, `postgrest${exe}`), [], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: {
        ...process.env,
        PATH: `${PG_BIN}${path.delimiter}${process.env.PATH || ''}`,
        PGRST_DB_URI: `postgresql://authenticator:${config.databasePassword}@127.0.0.1:${databasePort}/postgres`,
        PGRST_DB_SCHEMAS: 'public',
        PGRST_DB_ANON_ROLE: 'anon',
        PGRST_JWT_SECRET: config.jwtSecret,
        PGRST_SERVER_HOST: '127.0.0.1',
        PGRST_SERVER_PORT: String(port),
        PGRST_LOG_LEVEL: 'error',
      },
    });
    state.child = child;
    child.stderr.on('data', (text) => process.stderr.write(`[postgrest] ${text}`));
    child.once('error', (error) => console.error('postgrest', error.message));
    child.once('exit', () => { if (!state.stopping) setTimeout(launch, 1000); });
  };
  launch();
  const key = serviceKey(config);
  for (let i = 0; i < 120; i += 1) {
    const ok = await fetch(`http://127.0.0.1:${port}/customers?limit=1`, { headers: { Authorization: `Bearer ${key}` } })
      .then((res) => res.ok, () => false);
    if (ok) return { ...state, key, stop: () => { state.stopping = true; state.child.kill(); } };
    await new Promise((resolve) => { setTimeout(resolve, 500); });
  }
  state.stopping = true;
  state.child.kill();
  throw new Error('The ERP database service did not start.');
}

module.exports = {
  schemaFiles, startPostgres, stopPostgres, localPool, applySchema, startPostgrest,
};
