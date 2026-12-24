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
const { shiftOnline, lockTables } = require('./shift');
const {
  syncTables, mergeTables, rememberEqual, forget, forgetMerge, fingerprint,
} = require('./sync');

const TICK = 30 * 1000;
const BACKUP_EVERY = 5 * 60 * 1000;
const ONLINE_EVERY = 2 * 60 * 1000;
const SPARE_EVERY = 15 * 60 * 1000;
const KEEP_DAILY = 14;
const KEEP_BEFORE = 5;
const FILES = path.join(DATA_DIR, 'backups');
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function createControl({ config, pool, onDataReplaced, stop, reopen }) {
  fs.mkdirSync(FILES, { recursive: true });
  let job = null;
  const status = { cloud: null, file: null, online: null, spare: null };
  const nextRun = { backup: 0, online: 0, spare: 0 };
  /** Staff password hashing arrives with signed sessions; without them, a phone on the wifi could pose as admin. */
  const lanAllowed = fs.existsSync(path.join(API_DIR, '_lib', 'lib', 'signedToken.js'));

  /** One job at a time: a copy and a backup must never overlap. */
  async function exclusive(name, work, background = false) {
    // A click waits for the program's own regular copy instead of being refused.
    for (let i = 0; job?.background && i < 600; i += 1) await new Promise((resolve) => { setTimeout(resolve, 100); });
    if (job) throw new UserError(`Abhi "${job.name}" chal raha hai. Us ke mukammal hone ka intezar karein.`);
    job = { name, table: '', rows: 0, background };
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

  /**
   * This computer holds the office's data. config.onlineUrl is the database of the website and
   * the online ERP: changes go both ways. config.spareUrl only receives a copy.
   */
  async function tick() {
    if (!config.ready || job) return;
    const now = Date.now();
    const due = {
      online: Boolean(config.onlineUrl) && now >= nextRun.online,
      spare: Boolean(config.spareUrl) && now >= nextRun.spare,
      backup: now >= nextRun.backup,
    };
    if (!due.online && !due.spare && !due.backup) return;
    await exclusive(due.online ? 'Online ERP se milana' : 'Backup', async () => {
      if (due.online) nextRun.online = now + ONLINE_EVERY;
      if (due.spare) nextRun.spare = now + SPARE_EVERY;
      if (due.backup) nextRun.backup = now + BACKUP_EVERY;
      // Each keeps its own error in status, and one failing must not stop the next.
      if (due.online) await meetOnline().catch(() => {});
      if (due.spare) await feedSpare().catch(() => {});
      if (due.backup) await dailyFile();
      if (due.backup && config.backupUrl) await cloudBackup(parseConnection(config.backupUrl)).catch(() => {});
    }, true).catch(() => {});
  }

  /** Runs work(local, remote) with a transaction open on both. The remote side is saved first. */
  async function together(settings, work, { readOnlyRemote = false } = {}) {
    const remote = await connect(settings);
    const local = await pool.connect();
    try {
      await remote.query(`begin isolation level repeatable read${readOnlyRemote ? ' read only' : ''}`);
      await local.query('begin isolation level repeatable read');
      const result = await work(local, remote);
      await remote.query('commit');
      await local.query('commit');
      return result;
    } catch (error) {
      await remote.query('rollback').catch(() => {});
      await local.query('rollback').catch(() => {});
      throw error;
    } finally {
      local.release();
      await remote.end().catch(() => {});
    }
  }

  async function reporting(name, work) {
    try {
      const result = await work();
      status[name] = { ok: true };
      config[`${name}At`] = new Date().toISOString();
      saveConfig(config);
      return result;
    } catch (error) {
      status[name] = { ok: false, error: explain(error) };
      console.error(name, error.message);
      throw error;
    }
  }

  /** Joins the changes of this computer and the online database. */
  const meetOnline = (progress, allowDeletes = false) => reporting('online', async () => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const { moved, seen } = await together(parseConnection(config.onlineUrl), async (local, remote) => {
          const changes = await mergeTables({ local, remote, allowDeletes, onProgress: progress });
          await lockTables(remote, changes.created);
          return { moved: changes, seen: await fingerprint(remote) };
        });
        config.onlineSeen = seen;
        if (moved.toOffice) onDataReplaced();
        return moved;
      } catch (error) {
        // Somebody saved the same row at this very moment. Nothing was written, so start again.
        if (!['40001', '40P01'].includes(error.code) || attempt === 4) throw error;
      }
    }
  });

  /** This computer to the spare. Stops if somebody has worked on the spare meanwhile. */
  const feedSpare = (progress, first = false) => reporting('spare', async () => {
    const { moved, seen } = await together(parseConnection(config.spareUrl), async (local, remote) => {
      if (!first && await fingerprint(remote) !== config.spareSeen) {
        throw new UserError('Spare Supabase mein nayi entries hui hain, is liye us par copy rok di gayi hai taake woh mit na jayen.');
      }
      if (first) await forget(local, 'spare');
      const changes = await syncTables({ source: local, target: remote, state: local, link: 'spare', onProgress: progress });
      await lockTables(remote, changes.created);
      return { moved: changes, seen: await fingerprint(remote) };
    });
    config.spareSeen = seen;
    return moved;
  });

  async function saveBefore() {
    await saveFile(`before-${new Date().toISOString().replace(/[:.]/g, '-')}.erpbackup`);
    prune('before-', KEEP_BEFORE);
  }

  async function saveRemoteBefore(settings) {
    const file = path.join(FILES, `before-${new Date().toISOString().replace(/[:.]/g, '-')}-online.erpbackup`);
    await withRemote(settings, postgresSource, (source) => writeFile(source, file));
    prune('before-', KEEP_BEFORE);
  }

  async function bringIn(source, progress) {
    const { rows: [{ found }] } = await pool.query('select exists (select 1 from public.orders) or exists (select 1 from public.users) as found');
    if (found) await saveBefore();
    const result = await replaceAll(pool, source, progress);
    const local = await pool.connect();
    try { await forgetMerge(local); } finally { local.release(); }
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
    /** Fills an empty project, or joins one that already holds the online ERP. From then on both are kept equal. */
    async linkOnline({ connection, password, join, allowDeletes }) {
      if (!config.ready) throw new UserError('Pehle ERP ka purana data is computer par layein.');
      const settings = parseConnection(connection, password);
      return exclusive('Online ERP se jorna', async (progress) => {
        const remote = await connect(settings);
        let result = {};
        try {
          const found = await holdsErp(remote);
          if (found && join !== true) {
            const { rows: [{ count }] } = await remote.query('select count(*)::int as count from public.orders');
            const error = new UserError('Is Supabase mein pehle se ERP ka data hai.');
            error.code = 'ERP_FOUND';
            error.owner = { orders: count };
            throw error;
          }
          await saveBefore();
          const local = await pool.connect();
          try {
            if (found) {
              await forgetMerge(local);
            } else {
              const source = await postgresSource(local);
              try { result = await shiftOnline(remote, source, progress); } finally { await source.close(); }
            }
          } finally {
            local.release();
          }
        } finally {
          await remote.end().catch(() => {});
        }
        const previous = config.onlineUrl;
        config.onlineUrl = toUrl(settings);
        try {
          if (!result.counts) await saveRemoteBefore(settings);
          const moved = await meetOnline(progress, allowDeletes === true);
          return { ...result, ...moved, project: projectName(settings) };
        } catch (error) {
          // A project that was just filled stays linked: the next round goes on from there.
          if (!result.counts) config.onlineUrl = previous;
          throw error;
        } finally {
          saveConfig(config);
        }
      });
    },
    async onlineNow({ allowDeletes }) {
      if (!config.onlineUrl) throw new UserError('Pehle online ERP wala Supabase jorein.');
      return exclusive('Online ERP se milana', async (progress) => {
        const moved = await meetOnline(progress, allowDeletes === true);
        if (config.spareUrl) await feedSpare(progress).catch(() => {});
        return moved;
      });
    },
    async setSpare({ connection, password, join }) {
      if (!config.onlineUrl) throw new UserError('Pehle online ERP wala Supabase jorein, phir spare.');
      const settings = parseConnection(connection, password);
      if (sameProject(settings, parseConnection(config.onlineUrl))) throw new UserError('Yeh to online ERP wala Supabase hai. Spare koi doosra project hona chahiye.');
      return exclusive('Spare Supabase tayyar karna', async (progress) => {
        const remote = await connect(settings);
        try {
          const erp = await holdsErp(remote);
          if (erp && join !== true) {
            const { rows: [{ count }] } = await remote.query('select count(*)::int as count from public.orders');
            const error = new UserError('Is Supabase mein pehle se ERP ka data hai.');
            error.code = 'ERP_FOUND';
            error.owner = { orders: count };
            throw error;
          }
          if (!erp) {
            const local = await pool.connect();
            try {
              const source = await postgresSource(local);
              try { await shiftOnline(remote, source, progress); } finally { await source.close(); }
            } finally { local.release(); }
          }
        } finally {
          await remote.end().catch(() => {});
        }
        if (join === true) await saveRemoteBefore(settings);
        const previous = config.spareUrl;
        config.spareUrl = toUrl(settings);
        try { return { ...await feedSpare(progress, true), project: projectName(settings) }; } catch (error) {
          config.spareUrl = previous;
          saveConfig(config);
          throw error;
        }
      });
    },
    /**
     * The spare becomes the online database and the old one the spare. The person then changes
     * the two values in Hostinger; this only prepares the spare and works with it from now on.
     */
    async useSpare() {
      if (!config.spareUrl) throw new UserError('Koi spare Supabase jura hua nahi hai.');
      return exclusive('Spare Supabase par jana', async (progress) => {
        // If the online database can still be reached, take the website's last orders from it.
        const complete = await meetOnline(progress).then(() => true, () => false);
        await feedSpare(progress);
        const spare = parseConnection(config.spareUrl);
        await together(spare, async (local, remote) => {
          await rememberEqual(local, remote);
          // What the old project holds is compared row by row when it can be reached again.
          await forget(local, 'spare');
        }, { readOnlyRemote: true });
        const { spareUrl, spareSeen } = config;
        Object.assign(config, {
          onlineUrl: spareUrl, onlineSeen: spareSeen, onlineAt: new Date().toISOString(),
          spareUrl: config.onlineUrl, spareSeen: config.onlineSeen, spareAt: undefined,
        });
        Object.assign(status, { online: { ok: true }, spare: null });
        saveConfig(config);
        return { complete, project: projectName(spare) };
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

  const DAY = 24 * 60 * 60 * 1000;
  const onlineLate = () => Boolean(config.onlineUrl) && (!config.onlineAt || Date.now() - Date.parse(config.onlineAt) > DAY);
  const backupLate = () => config.ready && !config.onlineUrl && (!config.lastBackupAt || Date.now() - Date.parse(config.lastBackupAt) > DAY);

  const router = express.Router();
  // Pages inside the ERP may ask this from another office computer; it carries no detail.
  router.get('/notice', (_req, res) => res.json({ backupLate: backupLate(), onlineLate: onlineLate() }));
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
  router.get('/api/status', async (_req, res) => {
    const { rows: conflicts } = await pool.query('select at, table_name as "table", id, columns from erp_local.sync_conflicts order by at desc limit 20').catch(() => ({ rows: [] }));
    res.json({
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
      online: {
        connected: Boolean(config.onlineUrl),
        host: config.onlineUrl ? projectName(parseConnection(config.onlineUrl)) : '',
        lastAt: config.onlineAt || null,
        last: status.online,
        late: onlineLate(),
        conflicts,
      },
      spare: { connected: Boolean(config.spareUrl), host: config.spareUrl ? projectName(parseConnection(config.spareUrl)) : '', lastAt: config.spareAt || null, last: status.spare },
      files: listFiles(),
      folder: FILES,
      fileError: status.file?.ok === false ? status.file.error : '',
    });
  });
  router.post('/api/:action', express.json(), async (req, res) => {
    // A page on another site cannot send this header without permission.
    if (req.get('x-erp-local') !== '1') return res.status(403).json({ error: 'Not allowed' });
    const action = Object.hasOwn(actions, req.params.action) ? actions[req.params.action] : null;
    if (!action) return res.status(404).json({ error: 'Not found' });
    try {
      return res.json({ ok: true, ...await action(req.body || {}) });
    } catch (error) {
      if (!(error instanceof UserError)) console.error(req.params.action, error);
      return res.status(400).json({ error: explain(error), code: error instanceof UserError ? error.code : undefined, owner: error.owner });
    }
  });

  return {
    router,
    start() {
      setTimeout(tick, 5000).unref();
      setInterval(tick, TICK).unref();
    },
  };
}

const holdsErp = async (remote) => (await remote.query("select to_regclass('public.orders') is not null and to_regclass('public.customers') is not null as yes")).rows[0].yes;
const projectName = (settings) => settings.user.split('.')[1] || settings.host;
const sameProject = (a, b) => a.host === b.host && a.port === b.port && a.user === b.user && a.database === b.database;
const officeAddresses = () => Object.values(os.networkInterfaces()).flat()
  .filter((net) => net.family === 'IPv4' && !net.internal).map((net) => net.address);

module.exports = { createControl };
