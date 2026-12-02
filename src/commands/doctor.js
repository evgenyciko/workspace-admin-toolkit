// Checks the setup step by step and says exactly what to fix.
const fs = require('fs');
const ui = require('../ui');
const { SCOPES, readKey, directory, siteVerification } = require('../google');
const { Cloudflare } = require('../cloudflare');
const { explain } = require('../errors');

async function test(label, fn) {
  try {
    const detail = await fn();
    ui.ok(detail ? `${label}: ${detail}` : label);
    return true;
  } catch (err) {
    const { message, hint } = explain(err);
    ui.fail(`${label}: ${message}`);
    if (hint) ui.hint(hint);
    return false;
  }
}

async function run(cfg) {
  ui.title('Checking your setup');
  let good = true;

  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 18) ui.ok(`Node.js ${process.versions.node}`);
  else {
    ui.fail(`Node.js ${process.versions.node} is too old`);
    ui.hint('Install Node.js 18 or newer from https://nodejs.org');
    return false;
  }

  if (fs.existsSync(cfg.envFile)) ui.ok('.env file found');
  else {
    ui.fail('.env file not found');
    ui.hint('Copy .env.example, rename the copy to .env, and fill it in (README, step 6).');
    good = false;
  }

  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cfg.adminEmail)) ui.ok(`Admin email: ${cfg.adminEmail}`);
  else {
    ui.fail('GOOGLE_ADMIN_EMAIL is empty or not an email address');
    ui.hint('Set it to a super admin of your Workspace, e.g. GOOGLE_ADMIN_EMAIL=admin@yourcompany.com');
    good = false;
  }

  let key = null;
  try {
    key = readKey(cfg);
    ui.ok(`Service account key: ${key.client_email}`);
    ui.info(`Client ID for domain-wide delegation: ${ui.bold(key.client_id)}`);
  } catch (err) {
    const { message, hint } = explain(err);
    ui.fail(message);
    if (hint) ui.hint(hint);
    good = false;
  }

  if (key && cfg.adminEmail) {
    ui.title('Testing Google access');
    good = (await test('Read domains (Admin SDK)', async () => {
      const res = await directory(cfg, [SCOPES.domain]).domains.list({ customer: 'my_customer' });
      return `${(res.data.domains || []).length} domain(s)`;
    })) && good;
    good = (await test('Read users (Admin SDK)', async () => {
      await directory(cfg, [SCOPES.user]).users.list({ customer: 'my_customer', maxResults: 1 });
    })) && good;
    good = (await test('Site Verification API', async () => {
      await siteVerification(cfg).webResource.list();
    })) && good;
    ui.info('Scopes to paste in domain-wide delegation (all on one line):');
    console.log(`    ${Object.values(SCOPES).join(',')}`);
  }

  ui.title('Testing Cloudflare (only needed to add or remove domains)');
  if (!cfg.cfToken) ui.warn('CF_API_TOKEN is empty. "Check email DNS", "List domains" and "Remove aliases" still work.');
  else {
    good = (await test('Cloudflare token', async () => `${await new Cloudflare(cfg.cfToken).countZones()} zone(s) visible`)) && good;
  }

  console.log('');
  if (good) ui.ok(ui.green('Setup looks good. You can use every menu item.'));
  else ui.warn('Fix the items marked ✗, then run this check again.');
  return good;
}

module.exports = { run };
