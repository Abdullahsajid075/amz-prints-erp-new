/** Settings of this installation. Kept in the data folder, never in the program folder or the repository. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.AMZ_ERP_DATA
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'AMZ ERP Data');
const API_DIR = process.env.AMZ_ERP_API || path.join(ROOT, 'api');
const FILE = path.join(DATA_DIR, 'config.json');
const secret = () => randomBytes(32).toString('hex');

function saveConfig(config) {
  // Write aside and rename, so a power cut cannot leave half a file.
  fs.writeFileSync(`${FILE}.new`, JSON.stringify(config, null, 2), { mode: 0o600 });
  fs.renameSync(`${FILE}.new`, FILE);
}

function loadConfig() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (fs.existsSync(path.join(DATA_DIR, 'database'))) {
    throw new Error(`${FILE} is missing, but a database exists beside it. Put the file back; nothing was changed.`);
  }
  const config = {
    installId: randomUUID(),
    port: Number(process.env.AMZ_ERP_PORT || 3210),
    lan: false,
    ready: false,
    databasePassword: secret(),
    jwtSecret: secret(),
    recoveryPassword: secret(),
    backupUrl: '',
  };
  saveConfig(config);
  return config;
}

module.exports = { ROOT, API_DIR, DATA_DIR, loadConfig, saveConfig };
