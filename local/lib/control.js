/** The setup and backup page at /local, and the jobs behind it. Only the ERP computer itself can use it. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const QRCode = require('qrcode');
const { API_DIR, DATA_DIR, ROOT, saveConfig } = require('./config');
const {
  UserError, connect, parseConnection, toUrl, explain, postgresSource, cloudSource, fileSource, writeFile, replaceAll,
} = require('./sources');
const { pushBackup } = require('./backup');
const { shiftOnline } = require('./shift');

const BACKUP_EVERY = 5 * 60 * 1000;
const KEEP_DAILY = 14;
const KEEP_BEFORE = 5;
const FILES = path.join(DATA_DIR, 'backups');
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function createControl({ config, pool, onDataReplaced, stop, reopen }) {
  fs.mkdirSync(FILES, { recursive: true });
  let job = null;
  const status = { cloud: null, file: null };
  /** Staff password hashing arrives with signed sessions; without them, a phone on the wifi could pose as admin. */
  const lanAllowed = fs.existsSync(path.join(API_DIR, '_lib', 'lib', 'signedToken.js'));

  /** One job at a time: a copy and a backup must never overlap. */
  async function exclusive(name, work) {
    if (job) throw new UserError(`Abhi "${job.name}" chal raha hai. Us ke mukammal hone ka intezar karein.`);
    job = { name, table: '', rows: 0 };
    try { return await work((table, rows) => { job.table = table; job.rows = rows; }); } finally { job = null; }
  }

  const stamp = () => {
    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  };
  const listFiles = () => fs.readdirSync(FILES).filter((name) => /^(daily|before)-.*\.erpbackup$/.test(name)).sort().reverse()
    .map((name) => {
      const stat = fs.statSync(path.join(FILES, name));
      return { name, size: stat.size, at: stat.mtime.toISOString() };
    });

  async function saveFile(name) {
    const client = await pool.connect();
    try {
      const source = await postgresSource(client);
      try { await writeFile(source, path.join(FILES, name)); } finally { await source.close(); }
    } finally {
      client.release();
    }
  }
  function prune(prefix, keep) {
    listFiles().filter((file) => file.name.startsWith(prefix)).slice(keep)
      .forEach((file) => fs.rmSync(path.join(FILES, file.name), { force: true }));
  }

  async function dailyFile() {
    const name = `daily-${stamp()}.erpbackup`;
    if (fs.existsSync(path.join(FILES, name))) return;
    try {
      await saveFile(name);
      prune('daily-', KEEP_DAILY);
      status.file = { ok: true, at: new Date().toISOString() };
    } catch (error) {
      status.file = { ok: false, at: new Date().toISOString(), error: explain(error) };
      console.error('daily backup file', error);
    }
  }

  async function cloudBackup(settings, options = {}) {
    let remote;
    try {
      remote = await connect(settings);
      const result = await pushBackup(pool, remote, { installId: config.installId, computer: os.hostname(), ...options });
      config.lastBackupAt = new Date().toISOString();
      saveConfig(config);
      status.cloud = { ok: true, ...result };
      return result;
    } catch (error) {
      if (error.code !== 'OTHER_BACKUP') console.error('cloud backup', error.message);
      if (!options.claim) status.cloud = { ok: false, at: new Date().toISOString(), error: explain(error) };
      throw error;
    } finally {
      await remote?.end().catch(() => {});
    }
  }

  async function tick() {
    if (!config.ready || job) return;
    await exclusive('Backup', async () => {
      await dailyFile();
      if (config.backupUrl) await cloudBackup(parseConnection(config.backupUrl));
    }).catch(() => { /* kept in status, shown on the page and inside the ERP */ });
  }

  async function bringIn(source, progress) {
    const { rows: [{ found }] } = await pool.query('select exists (select 1 from public.orders) or exists (select 1 from public.users) as found');
    if (found) {
      await saveFile(`before-${new Date().toISOString().replace(/[:.]/g, '-')}.erpbackup`);
      prune('before-', KEEP_BEFORE);
    }
    const result = await replaceAll(pool, source, progress);
    config.ready = true;
    saveConfig(config);
    onDataReplaced();
    return result;
  }

  const actions = {
    async import({ connection, password }) {
      const settings = parseConnection(connection, password);
      if (config.backupUrl && sameProject(settings, parseConnection(config.backupUrl))) {
        throw new UserError('Yeh backup wala Supabase hai. Purana data asal ERP wale Supabase se lana hai.');
      }
      return exclusive('Data lana', (progress) => withRemote(settings, postgresSource, (source) => bringIn(source, progress)));
    },
    async restoreCloud({ connection, password }) {
      const settings = parseConnection(connection || config.backupUrl, connection ? password : undefined);
      return exclusive('Backup wapas lana', (progress) => withRemote(settings, cloudSource, (source) => bringIn(source, progress)));
    },
    async restoreFile({ name }) {
      if (!listFiles().some((file) => file.name === name)) throw new UserError('Yeh backup file nahi mili.');
      return exclusive('Backup wapas lana', async (progress) => bringIn(await fileSource(path.join(FILES, name)), progress));
    },
    async startEmpty({ password }) {
      if (config.ready) throw new UserError('ERP pehle se chal raha hai.');
      const chosen = String(password || '').trim();
      if (chosen.length < 8) throw new UserError('Password kam az kam 8 characters ka rakhein.');
      await pool.query(`insert into public.users (id, username, password, name, role, status, email)
        values ('user_admin', 'admin', $1, 'Admin', 'Super Admin', 'Active', 'admin')
        on conflict (id) do update set password = excluded.password`, [chosen]);
      config.ready = true;
      saveConfig(config);
      onDataReplaced();
      return {};
    },
    async setBackup({ connection, password, takeOver }) {
      if (!config.ready) throw new UserError('Pehle ERP ka data set karein, phir backup.');
      const settings = parseConnection(connection, password);
      return exclusive('Pehla backup', async () => {
        const result = await cloudBackup(settings, { claim: true, takeOver: takeOver === true });
        config.backupUrl = toUrl(settings);
        saveConfig(config);
        return result;
      });
    },
    async shiftOnline({ connection, password }) {
      if (!config.ready) throw new UserError('Pehle ERP ka purana data is computer par layein.');
      const settings = parseConnection(connection, password);
      return exclusive('Naye Supabase par shift', async (progress) => {
        const remote = await connect(settings);
        const local = await pool.connect();
        try {
          const source = await postgresSource(local);
          try { return { ...await shiftOnline(remote, source, progress), project: projectName(settings) }; } finally { await source.close(); }
        } finally {
          local.release();
          await remote.end().catch(() => {});
        }
      });
    },
    async backupNow() {
      if (!config.backupUrl) throw new UserError('Pehle backup wala Supabase jorein.');
      return exclusive('Backup', () => cloudBackup(parseConnection(config.backupUrl)));
    },
    async setLan({ on }) {
      if (on && !lanAllowed) throw new UserError('Yeh ERP ke login ki nayi security ke baghair on nahi ho sakta.');
      config.lan = on === true;
      saveConfig(config);
      setTimeout(reopen, 300);
      return {};
    },
    async stop() {
      if (job) throw new UserError(`Abhi "${job.name}" chal raha hai.`);
      setTimeout(stop, 200);
      return {};
    },
  };

  async function withRemote(settings, open, work) {
    const remote = await connect(settings);
    try {
      const source = await open(remote);
      try { return await work(source); } finally { await source.close(); }
    } finally {
      await remote.end().catch(() => {});
    }
  }

  const backupLate = () => config.ready && (!config.lastBackupAt || Date.now() - Date.parse(config.lastBackupAt) > 24 * 60 * 60 * 1000);

  const router = express.Router();
  // Pages inside the ERP may ask this from another office computer; it carries no detail.
  router.get('/notice', (_req, res) => res.json({ backupLate: backupLate() }));
  router.get('/qr', async (req, res) => {
    const size = Math.min(600, Math.max(40, parseInt(req.query.size, 10) || 88));
    try {
      res.type('svg').send(await QRCode.toString(String(req.query.data || ' '), { type: 'svg', width: size, margin: 0 }));
    } catch {
      res.status(400).end();
    }
  });
  router.get('/notice.js', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'notice.js')));

  router.use((req, res, next) => {
    // The Host check stops a website from reaching this page under its own name.
    if (LOOPBACK.has(req.socket.remoteAddress) && ['localhost', '127.0.0.1'].includes(req.hostname)) return next();
    return res.status(403).type('text').send('Yeh page sirf ERP wale computer par khulta hai.');
  });
  router.get('/', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));
  router.get('/api/status', (_req, res) => res.json({
    ready: config.ready,
    job,
    lan: { on: config.lan, allowed: lanAllowed, port: config.port, addresses: officeAddresses() },
    backup: {
      connected: Boolean(config.backupUrl),
      host: config.backupUrl ? projectName(parseConnection(config.backupUrl)) : '',
      lastAt: config.lastBackupAt || null,
      last: status.cloud,
      late: backupLate(),
    },
    files: listFiles(),
    folder: FILES,
    fileError: status.file?.ok === false ? status.file.error : '',
  }));
  router.post('/api/:action', express.json(), async (req, res) => {
    // A page on another site cannot send this header without permission.
    if (req.get('x-erp-local') !== '1') return res.status(403).json({ error: 'Not allowed' });
    const action = Object.hasOwn(actions, req.params.action) ? actions[req.params.action] : null;
    if (!action) return res.status(404).json({ error: 'Not found' });
    try {
      return res.json({ ok: true, ...await action(req.body || {}) });
    } catch (error) {
      if (!(error instanceof UserError)) console.error(req.params.action, error);
      return res.status(400).json({ error: explain(error), code: error.code === 'OTHER_BACKUP' ? error.code : undefined, owner: error.owner });
    }
  });

  return {
    router,
    start() {
      setTimeout(tick, 5000).unref();
      setInterval(tick, BACKUP_EVERY).unref();
    },
  };
}

const projectName = (settings) => settings.user.split('.')[1] || settings.host;
const sameProject = (a, b) => a.host === b.host && a.port === b.port && a.user === b.user && a.database === b.database;
const officeAddresses = () => Object.values(os.networkInterfaces()).flat()
  .filter((net) => net.family === 'IPv4' && !net.internal).map((net) => net.address);

module.exports = { createControl };
