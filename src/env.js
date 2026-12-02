const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

// Reads KEY=value lines from .env without extra packages.
// override=true re-reads the file, so edits show up without restarting the menu.
function loadEnv(override = false) {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return false;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let value = m[2];
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    if (override || process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
  return true;
}

function getConfig() {
  return {
    root: ROOT,
    envFile: path.join(ROOT, '.env'),
    adminEmail: (process.env.GOOGLE_ADMIN_EMAIL || '').trim(),
    keyFile: path.resolve(ROOT, (process.env.GOOGLE_KEY_FILE || 'service-account.json').trim()),
    cfToken: (process.env.CF_API_TOKEN || '').trim(),
  };
}

module.exports = { loadEnv, getConfig, ROOT };
