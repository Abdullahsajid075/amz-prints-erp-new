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
const { syncTables, rememberAll, forget, fingerprint } = require('./sync');

const TICK = 60 * 1000;
const BACKUP_EVERY = 5 * 60 * 1000;
const COPY_EVERY = 15 * 60 * 1000;
const KEEP_DAILY = 14;
const KEEP_BEFORE = 5;
const FILES = path.join(DATA_DIR, 'backups');
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function createControl({ config, pool, onDataReplaced, stop, reopen }) {
  fs.mkdirSync(FILES, { recursive: true });
  let job = null;
  const status = { cloud: null, file: null, online: null, spare: null };
  const nextRun = { backup: 0, copy: 0 };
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
   * config.mode says where the real data is.
   *   absent    this computer. Its changes go to the backup.
   *   'copy'    the online ERP. This computer follows it and accepts no entries.
   *   'standin' this computer, for as long as the online ERP is down.
   */
  async function tick() {
    if (!config.ready || job) return;
    const now = Date.now();
    const copy = config.mode === 'copy' && now >= nextRun.copy;
    const backup = now >= nextRun.backup;
    if (!copy && !backup) return;
    await exclusive(copy ? 'Online ERP ki copy' : 'Backup', async () => {
      if (copy) nextRun.copy = now + COPY_EVERY;
      if (backup) nextRun.backup = now + BACKUP_EVERY;
      // Each keeps its own error in status, and one failing must not stop the next.
      if (copy) await followOnline().catch(() => {});
      await dailyFile();
      if (copy && config.spareUrl) await feedSpare().catch(() => {});
      if (backup && config.backupUrl) await cloudBackup(parseConnection(config.backupUrl)).catch(() => {});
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

  /** Online to this computer. */
  const followOnline = (progress) => reporting('online', async () => {
    const settings = parseConnection(config.onlineUrl);
    const once = async () => {
      let seen;
      const result = await together(settings, async (local, remote) => {
        const changes = await syncTables({ source: remote, target: local, state: local, link: 'online', onProgress: progress });
        if (changes.sent || changes.removed || !config.onlineSeen) seen = await fingerprint(remote);
        return changes;
      }, { readOnlyRemote: true });
      // Only once the copy is really saved here: going back online trusts this value.
      if (seen) config.onlineSeen = seen;
      return result;
    };
    let moved;
    try { moved = await once(); } catch (error) {
      // Two rows swapped a unique number, or the online data breaks a rule this database has: take all of it instead.
      if (error.code !== '23505') throw error;
      await withRemote(settings, postgresSource, (source) => replaceAll(pool, source, progress));
      const local = await pool.connect();
      try { await forget(local, 'online'); } finally { local.release(); }
      delete config.onlineSeen;
      moved = { sent: 1, removed: 0 };
    }
    if (moved.sent || moved.removed) onDataReplaced();
    return moved;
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

  function follow(settings) {
    config.onlineUrl = toUrl(settings);
    config.mode = 'copy';
    delete config.onlineSeen;
    nextRun.copy = 0;
    saveConfig(config);
  }

  const mustOwnData = () => {
    if (config.mode === 'copy') throw new UserError('Yeh computer online ERP ki copy hai. Yahan ka data online se khud aata hai.');
  };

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
    config.ready = true;
    saveConfig(config);
    onDataReplaced();
    return result;
  }

  const actions = {
    async import({ connection, password }) {
      mustOwnData();
      const settings = parseConnection(connection, password);
      if (config.backupUrl && sameProject(settings, parseConnection(config.backupUrl))) {
        throw new UserError('Yeh backup wala Supabase hai. Purana data asal ERP wale Supabase se lana hai.');
      }
      return exclusive('Data lana', (progress) => withRemote(settings, postgresSource, (source) => bringIn(source, progress)));
    },
    async restoreCloud({ connection, password }) {
      mustOwnData();
      const settings = parseConnection(connection || config.backupUrl, connection ? password : undefined);
      return exclusive('Backup wapas lana', (progress) => withRemote(settings, cloudSource, (source) => bringIn(source, progress)));
    },
    async restoreFile({ name }) {
      mustOwnData();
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
      mustOwnData();
      const settings = parseConnection(connection, password);
      return exclusive('Naye Supabase par shift', async (progress) => {
        const remote = await connect(settings);
        const local = await pool.connect();
        try {
          const source = await postgresSource(local);
          let result;
          try { result = await shiftOnline(remote, source, progress); } finally { await source.close(); }
          // Both sides are equal now, so the first copy back has nothing to download.
          await local.query('begin');
          await rememberAll(remote, local, 'online');
          await local.query('commit');
          follow(settings);
          return { ...result, project: projectName(settings) };
        } finally {
          local.release();
          await remote.end().catch(() => {});
        }
      });
    },
    /** For a computer whose data was moved online before this feature existed, or a second computer. */
    async followOnline({ connection, password }) {
      if (!config.ready) throw new UserError('Pehle ERP ka purana data is computer par layein.');
      mustOwnData();
      const settings = parseConnection(connection, password);
      return exclusive('Online ERP ki copy', async (progress) => {
        if (!await withRemote(settings, async (remote) => ({ found: await holdsErp(remote), close: async () => {} }), (source) => source.found)) {
          throw new UserError('Is Supabase project mein ERP ka data nahi hai.');
        }
        await saveBefore();
        const previous = { mode: config.mode, onlineUrl: config.onlineUrl };
        follow(settings);
        try { return await followOnline(progress); } catch (error) {
          Object.assign(config, previous);
          saveConfig(config);
          throw error;
        }
      });
    },
    async copyNow() {
      if (config.mode !== 'copy') throw new UserError('Yeh computer abhi online ERP ki copy nahi hai.');
      return exclusive('Online ERP ki copy', async (progress) => {
        const moved = await followOnline(progress);
        if (config.spareUrl) await feedSpare(progress);
        return moved;
      });
    },
    async startStandin() {
      if (config.mode !== 'copy') throw new UserError('Yeh computer pehle se apne data par chal raha hai.');
      return exclusive('Is computer par kaam shuru karna', async (progress) => {
        // If the online ERP can still be reached, begin from its very latest data.
        await followOnline(progress).catch(() => {});
        config.mode = 'standin';
        nextRun.backup = 0;
        saveConfig(config);
        return { fresh: status.online.ok, lastAt: config.onlineAt };
      });
    },
    /** keep: '' asks first when both sides changed; 'local' and 'online' are the person's answer. */
    async endStandin({ keep }) {
      if (config.mode !== 'standin') throw new UserError('Yeh computer abhi online ERP ki jagah nahi chal raha.');
      return exclusive('Online ERP par wapas jana', async (progress) => {
        await saveBefore();
        if (keep !== 'online') {
          const settings = parseConnection(config.onlineUrl);
          if (keep === 'local') await saveRemoteBefore(settings);
          await together(settings, async (local, remote) => {
            if (keep !== 'local' && await fingerprint(remote) !== config.onlineSeen) {
              const error = new UserError('Online ERP mein bhi is dauran tabdeeli hui hai.');
              error.code = 'BOTH_CHANGED';
              throw error;
            }
            await forget(local, 'return');
            const { created } = await syncTables({ source: local, target: remote, state: local, link: 'return', onProgress: progress });
            await lockTables(remote, created);
            await forget(local, 'return');
            await rememberAll(remote, local, 'online');
          });
        }
        config.mode = 'copy';
        delete config.onlineSeen;
        nextRun.copy = 0;
        saveConfig(config);
        if (keep === 'online') await followOnline(progress);
        return {};
      });
    },
    async setSpare({ connection, password, replace }) {
      if (config.mode !== 'copy') throw new UserError('Pehle is computer ko online ERP ki copy banayein, phir spare jorein.');
      const settings = parseConnection(connection, password);
      if (sameProject(settings, parseConnection(config.onlineUrl))) throw new UserError('Yeh to online ERP wala Supabase hai. Spare koi doosra project hona chahiye.');
      return exclusive('Spare Supabase tayyar karna', async (progress) => {
        const remote = await connect(settings);
        try {
          const erp = await holdsErp(remote);
          if (erp && replace !== true) {
            const { rows: [{ count }] } = await remote.query('select count(*)::int as count from public.orders');
            const error = new UserError('Is Supabase mein pehle se ERP ka data hai.');
            error.code = 'SPARE_IN_USE';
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
        if (replace === true) await saveRemoteBefore(settings);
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
     * the two values in Hostinger; this only prepares the spare and follows it from now on.
     */
    async useSpare() {
      if (!config.spareUrl || !config.mode) throw new UserError('Koi spare Supabase jura hua nahi hai.');
      return exclusive('Spare Supabase par jana', async (progress) => {
        if (config.mode === 'copy') await followOnline(progress).catch(() => {});
        await feedSpare(progress);
        const spare = parseConnection(config.spareUrl);
        await together(spare, async (local, remote) => {
          await rememberAll(remote, local, 'online');
          // What the old project holds is compared row by row when it can be reached again.
          await forget(local, 'spare');
        }, { readOnlyRemote: true });
        const { spareUrl, spareSeen } = config;
        Object.assign(config, {
          mode: 'copy', onlineUrl: spareUrl, onlineSeen: spareSeen, onlineAt: new Date().toISOString(),
          spareUrl: config.onlineUrl, spareSeen: config.onlineSeen, spareAt: undefined,
        });
        Object.assign(status, { online: { ok: true }, spare: null });
        nextRun.copy = Date.now() + COPY_EVERY;
        saveConfig(config);
        return { project: projectName(spare) };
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
  const copyLate = () => config.mode === 'copy' && (!config.onlineAt || Date.now() - Date.parse(config.onlineAt) > DAY);
  const backupLate = () => config.ready && config.mode !== 'copy' && (!config.lastBackupAt || Date.now() - Date.parse(config.lastBackupAt) > DAY);

  const router = express.Router();
  // Pages inside the ERP may ask this from another office computer; it carries no detail.
  router.get('/notice', (_req, res) => res.json({ backupLate: backupLate(), copyLate: copyLate(), mode: config.mode || '' }));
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
    mode: config.mode || '',
    online: { host: config.onlineUrl ? projectName(parseConnection(config.onlineUrl)) : '', lastAt: config.onlineAt || null, last: status.online, late: copyLate() },
    spare: { connected: Boolean(config.spareUrl), host: config.spareUrl ? projectName(parseConnection(config.spareUrl)) : '', lastAt: config.spareAt || null, last: status.spare },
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
