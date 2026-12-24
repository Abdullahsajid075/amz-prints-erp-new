/** AMZ ERP on an office computer: database, ERP API and ERP pages in one program. */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { ROOT, API_DIR, DATA_DIR, loadConfig } = require('./lib/config');
const { startPostgres, stopPostgres, localPool, applySchema, startPostgrest } = require('./lib/database');

const WEB = process.env.AMZ_ERP_WEB || path.join(ROOT, 'web');

/** supabase-js asks for /rest/v1/<table>; PostgREST serves /<table>. */
function restBridge(target) {
  const agent = new http.Agent({ keepAlive: true });
  return http.createServer((req, res) => {
    if (!req.url.startsWith('/rest/v1/')) { res.writeHead(404).end(); return; }
    const upstream = http.request({
      host: '127.0.0.1', port: target, agent, method: req.method, path: req.url.slice('/rest/v1'.length), headers: req.headers,
    }, (answer) => {
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
    });
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(503, { 'content-type': 'application/json' });
      res.end('{"message":"ERP database is starting. Try again in a moment."}');
    });
    req.pipe(upstream);
  });
}

/** The Windows program runs without a window, so what would be printed goes to a file. */
function logToFile(file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 5 * 1024 * 1024) fs.renameSync(file, `${file}.old`);
  const write = (text) => { fs.appendFileSync(file, text); return true; };
  process.stdout.write = write;
  process.stderr.write = write;
}

const listen = (server, port, host) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, host, () => { server.off('error', reject); resolve(server.address().port); });
});

async function main() {
  const config = loadConfig();
  if (process.argv.includes('--log-file')) logToFile(path.join(DATA_DIR, 'erp.log'));
  let app = (_req, res) => {
    res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'retry-after': '2' });
    res.end('<meta http-equiv="refresh" content="2"><p style="font:16px sans-serif;padding:40px">ERP shuru ho raha hai...</p>');
  };
  const front = http.createServer((req, res) => app(req, res));
  const open = () => listen(front, config.port, config.lan ? '0.0.0.0' : '127.0.0.1');
  // Taking the port first also makes a second copy of the program stop here, before it touches the database.
  await open();

  const databasePort = await startPostgres(config);
  const pool = localPool(config, databasePort);
  let rest;
  let stopping = false;
  const stop = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    front.close();
    front.closeAllConnections();
    rest?.stop();
    await pool.end().catch(() => {});
    await stopPostgres();
    process.exit(code);
  };
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());

  try {
    await applySchema(pool, config);
    rest = await startPostgrest(config, databasePort);
    const bridge = restBridge(rest.port);
    const bridgePort = await listen(bridge, 0, '127.0.0.1');

    // The ERP API reads these when it is loaded, so they are set first.
    process.env.SUPABASE_URL = `http://127.0.0.1:${bridgePort}`;
    process.env.SUPABASE_API_KEY = rest.key;
    // Without this the API would accept its published first password.
    process.env.DEFAULT_ADMIN_PASSWORD = config.recoveryPassword;
    // Photos come from this computer's own database; no need for a second copy of them.
    process.env.ERP_CACHE_DIR = 'off';
    const api = require(path.join(API_DIR, '_lib', 'app.js'));
    const { clearCache } = require(path.join(API_DIR, '_lib', 'lib', 'memoCache.js'));
    const { clearPhotos } = require(path.join(API_DIR, '_lib', 'lib', 'photoCache.js'));
    const express = require('express');
    const { createControl } = require('./lib/control');

    const reopen = () => {
      front.close(() => open().catch((error) => { console.error(error); stop(1); }));
      front.closeAllConnections();
    };
    const control = createControl({ config, pool, onDataReplaced: () => { clearCache(); clearPhotos(); }, stop: () => stop(), reopen });
    const site = express();
    site.disable('x-powered-by');
    site.use('/local', control.router);
    site.use((req, res, next) => {
      if (config.ready) return next();
      return req.path === '/api' ? res.status(503).json({ message: 'Pehle ERP ka setup mukammal karein.' }) : res.redirect('/local/');
    });
    // While this computer only follows the online ERP, an entry made here would be lost at the next copy.
    site.use('/api', (req, res, next) => {
      const method = String(req.query._method || req.method).toUpperCase();
      if (config.mode !== 'copy' || method === 'GET' || /^\/auth\/login\/?$/.test(String(req.query.path))) return next();
      return res.json({ _status: 423, message: 'Yeh online ERP ki copy hai, yahan entry nahi hoti. Online ERP band ho to "Setup aur Backup" se is computer par kaam shuru karein.' });
    });
    site.all('/api', api);
    const page = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8')
      .replace('</body>', '<script src="/local/notice.js" defer></script></body>');
    const sendPage = (_req, res) => res.set('Cache-Control', 'no-cache').type('html').send(page);
    site.get(['/', '/index.html'], sendPage);
    site.use('/assets', express.static(path.join(WEB, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    site.use(express.static(WEB, { index: false }));
    site.get('*', sendPage);
    app = site;
    control.start();
    console.log(`AMZ ERP is ready on http://localhost:${config.port}  (data: ${DATA_DIR})`);
  } catch (error) {
    console.error(error);
    await stop(1);
  }
}

process.on('unhandledRejection', (reason) => console.error('Unhandled rejection', reason));
main().catch((error) => {
  if (error.code === 'EADDRINUSE') console.error('AMZ ERP is already running, or another program uses its port.');
  else console.error(error);
  process.exit(error.code === 'EADDRINUSE' ? 3 : 1);
});
