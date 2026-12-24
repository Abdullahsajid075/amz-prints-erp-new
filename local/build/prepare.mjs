/**
 * Gathers the whole program into local/out/app: node build/prepare.mjs [win32|linux]
 * Run after "npm ci" in api, frontend and local. No key or customer data goes in.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOCAL = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REPO = path.dirname(LOCAL);
const OUT = path.join(LOCAL, 'out', 'app');
const CACHE = path.join(LOCAL, 'out', 'cache');
const target = process.argv[2] || process.platform;

const NODE = 'v22.24.0';
const PGRST = 'v14.1';
const DOWNLOADS = {
  win32: [
    ['node.exe', `https://nodejs.org/dist/${NODE}/win-x64/node.exe`, 'sha256', 'f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825'],
    ['postgrest.zip', `https://github.com/PostgREST/postgrest/releases/download/${PGRST}/postgrest-${PGRST}-windows-x86-64.zip`, 'sha256', '7d34ac6d2c9ba8cb5cb7d169454e24f29be002de913bc12683b1c64f5c789d05'],
    ['postgres.tgz', 'https://registry.npmjs.org/@embedded-postgres/windows-x64/-/windows-x64-17.12.0-beta.19.tgz', 'sha512', 'BAbR0nRsyJZs/4wO7b5fyF3HsrhTevEo74zUr5nmFS+zX1s7MbrIOVSos0fGQoLNmpP1Ljj+Jik0B3JDz6xx9w=='],
  ],
  linux: [
    ['postgrest.tar.xz', `https://github.com/PostgREST/postgrest/releases/download/${PGRST}/postgrest-${PGRST}-linux-static-x86-64.tar.xz`, 'sha256', 'bdab6ab3389ca0d6c1f3b8363491674dbca71875c3f30261d92d8fecdde35277'],
    ['postgres.tgz', 'https://registry.npmjs.org/@embedded-postgres/linux-x64/-/linux-x64-17.12.0-beta.19.tgz', 'sha512', '8N6O9R9fadbb8Fnab2DUwhjVr4zKck8+Z1kTuEKiMdPvlzySv1vVNZLCttsv3ErkIkDwvHq0eWBNi9kAmfrPcw=='],
  ],
};
// Files the ERP pages load from the internet; here they come from the program itself.
const JSBARCODE = 'G5TKGyKY1zJo0ZQKFM1IIMfy0nF2rs92BLlCz+cU4/TazIc4ZH+X1GYeDRt7TKjrYqmPfTjwTBkU/QnQlsYiuA==';
const PDFJS = 'TdTZPf1trZ8/UFu5Cx/GXB7GZM30LT+wWUNfsi6Bq8ePLnb+woNKtDymI2mxZYBpMbonNFqKmiz684DIfnd8dA==';
const VENDOR = [
  ['https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js', 'JsBarcode.all.min.js',
    'https://registry.npmjs.org/jsbarcode/-/jsbarcode-3.11.6.tgz', 'package/dist/JsBarcode.all.min.js', JSBARCODE],
  ['https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${VERSION}/pdf.min.js', 'pdf.min.js',
    'https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-3.11.174.tgz', 'package/build/pdf.min.js', PDFJS],
  ['https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${VERSION}/pdf.worker.min.js', 'pdf.worker.min.js',
    'https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-3.11.174.tgz', 'package/build/pdf.worker.min.js', PDFJS],
];

async function download(name, url, algorithm, expected) {
  const file = path.join(CACHE, `${target}-${name}`);
  if (!fs.existsSync(file)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  const actual = createHash(algorithm).update(fs.readFileSync(file)).digest(algorithm === 'sha256' ? 'hex' : 'base64');
  if (actual !== expected) {
    fs.rmSync(file);
    throw new Error(`${url} is not the expected file: ${actual}`);
  }
  return file;
}
// Windows' own tar reads zip files too; Git's tar, which may come first on PATH, does not.
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
function unpack(file, into, ...only) {
  fs.mkdirSync(into, { recursive: true });
  execFileSync(TAR, ['-xf', file, '-C', into, ...only], { stdio: 'inherit' });
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

for (const item of ['server.js', 'package.json', 'lib', 'public', 'node_modules']) {
  fs.cpSync(path.join(LOCAL, item), path.join(OUT, item), { recursive: true });
}
for (const item of ['_lib', 'migrations', 'schema.sql', 'package.json', 'node_modules']) {
  fs.cpSync(path.join(REPO, 'api', item), path.join(OUT, 'api', item), {
    recursive: true, filter: (from) => !/[\\/]_lib[\\/]scripts|\.selftest\.js$|[\\/]\.env/.test(from),
  });
}

const vite = path.join(REPO, 'frontend', 'node_modules', 'vite', 'bin', 'vite.js');
const WEB = path.join(OUT, 'web');
execFileSync(process.execPath, [vite, 'build', '--outDir', WEB, '--emptyOutDir'], {
  cwd: path.join(REPO, 'frontend'), stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, REACT_APP_GAS_API_URL: '/api' },
});
for (const name of fs.readdirSync(WEB)) if (/installer.*\.zip$/.test(name)) fs.rmSync(path.join(WEB, name));

const scripts = fs.readdirSync(path.join(WEB, 'assets')).filter((name) => name.endsWith('.js')).map((name) => path.join(WEB, 'assets', name));
/** The build may keep "${VERSION}" as a variable under a short name, or write the number out. */
function swap(address, to) {
  const from = new RegExp(address.split('${VERSION}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+'), 'g');
  let found = 0;
  for (const file of scripts) {
    const text = fs.readFileSync(file, 'utf8');
    const changed = text.replace(from, () => to);
    if (changed === text) continue;
    fs.writeFileSync(file, changed);
    found += 1;
  }
  if (!found) throw new Error(`The ERP pages no longer use ${address}. Update build/prepare.mjs.`);
}
fs.mkdirSync(path.join(WEB, 'vendor'));
for (const [url, name, tarball, inside, sum] of VENDOR) {
  swap(url, `/vendor/${name}`);
  const box = path.join(CACHE, 'vendor');
  unpack(await download(path.basename(tarball), tarball, 'sha512', sum), box, inside);
  fs.copyFileSync(path.join(box, inside), path.join(WEB, 'vendor', name));
}
swap('https://api.qrserver.com/v1/create-qr-code/', '/local/qr');

// notice.js sends this button to the setup page.
swap('Download & Install Office ERP', 'Setup aur Backup');

const RUNTIME = path.join(OUT, 'runtime');
for (const [name, url, algorithm, sum] of DOWNLOADS[target]) {
  const file = await download(name, url, algorithm, sum);
  if (name === 'node.exe') { fs.mkdirSync(RUNTIME, { recursive: true }); fs.copyFileSync(file, path.join(RUNTIME, name)); }
  else if (name.startsWith('postgrest')) unpack(file, RUNTIME);
  else {
    const box = path.join(CACHE, `${target}-postgres`);
    fs.rmSync(box, { recursive: true, force: true });
    unpack(file, box);
    fs.cpSync(path.join(box, 'package', 'native'), path.join(RUNTIME, 'postgres'), {
      recursive: true, filter: (from) => !/[\\/]wx[a-z0-9_]+\.dll$/.test(from),
    });
    const links = path.join(RUNTIME, 'postgres', 'pg-symlinks.json');
    if (target === 'linux' && fs.existsSync(links)) {
      for (const link of JSON.parse(fs.readFileSync(links, 'utf8'))) {
        fs.symlinkSync(path.basename(link.source), path.join(RUNTIME, 'postgres', link.target.replace(/^native\//, '')));
      }
    }
    if (target === 'linux') for (const bin of fs.readdirSync(path.join(RUNTIME, 'postgres', 'bin'))) fs.chmodSync(path.join(RUNTIME, 'postgres', 'bin', bin), 0o755);
  }
}
console.log(`Ready: ${OUT}`);
