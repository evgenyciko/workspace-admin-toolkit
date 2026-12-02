// Removes email aliases ("alternate email addresses") from users.
// Can be limited to one domain and/or a list of users.
const ui = require('../ui');
const { SCOPES, directory } = require('../google');
const { saveCsv } = require('../files');
const { explain, status, withRetry } = require('../errors');

const PREVIEW_LINES = 15;

async function listAllUsers(dir) {
  const users = [];
  let pageToken;
  do {
    const res = await withRetry(() =>
      dir.users.list({
        customer: 'my_customer',
        maxResults: 500,
        pageToken,
        orderBy: 'email',
        fields: 'users(primaryEmail,aliases),nextPageToken',
      })
    );
    users.push(...(res.data.users || []));
    pageToken = res.data.nextPageToken;
    process.stdout.write(`  ${ui.dim(`· Reading users... ${users.length}`)}\r`);
  } while (pageToken);
  process.stdout.write(' '.repeat(40) + '\r');
  return users;
}

async function plan(cfg, { domain, users: userList }) {
  const dir = directory(cfg, [SCOPES.user]);
  const notFound = [];
  let users;

  if (userList?.length) {
    users = [];
    for (const email of userList) {
      try {
        const res = await withRetry(() => dir.users.get({ userKey: email, fields: 'primaryEmail,aliases' }));
        users.push(res.data);
      } catch (err) {
        if (status(err) === 404) notFound.push(email);
        else throw err;
      }
    }
  } else {
    users = await listAllUsers(dir);
  }

  const suffix = domain ? `@${domain}` : null;
  const items = [];
  for (const u of users) {
    for (const alias of u.aliases || []) {
      if (!suffix || alias.toLowerCase().endsWith(suffix)) items.push({ user: u.primaryEmail, alias });
    }
  }
  return { items, userCount: users.length, notFound, domain };
}

function printPlan(p) {
  const owners = new Set(p.items.map((i) => i.user)).size;
  ui.title('Aliases to remove');
  ui.info(`Users checked: ${p.userCount}${p.domain ? `, only aliases ending in @${p.domain}` : ', all domains'}`);
  p.notFound.forEach((e) => ui.warn(`User not found: ${e}`));
  if (p.items.length === 0) {
    ui.ok('No aliases to remove.');
    return 0;
  }
  p.items.slice(0, PREVIEW_LINES).forEach((i) => ui.todo(`${i.user}  →  remove ${i.alias}`));
  if (p.items.length > PREVIEW_LINES) ui.info(`...and ${p.items.length - PREVIEW_LINES} more`);
  ui.info(`Total: ${ui.bold(p.items.length)} alias(es) from ${owners} user(s)`);
  return p.items.length;
}

async function apply(cfg, p) {
  const dir = directory(cfg, [SCOPES.user]);
  const rows = [];
  let done = 0;
  let failed = 0;

  for (const [index, item] of p.items.entries()) {
    try {
      await withRetry(() => dir.users.aliases.delete({ userKey: item.user, alias: item.alias }));
      rows.push([item.user, item.alias, 'removed', '']);
      done++;
    } catch (err) {
      const { message } = explain(err);
      rows.push([item.user, item.alias, 'failed', message]);
      ui.fail(`${item.alias}: ${message}`);
      failed++;
    }
    process.stdout.write(`  ${ui.dim(`· ${index + 1}/${p.items.length} processed`)}\r`);
  }
  console.log('');
  ui.ok(`Removed: ${done}`);
  if (failed) ui.fail(`Failed: ${failed}`);
  const file = saveCsv(cfg.root, 'aliases-remove', ['user', 'alias', 'result', 'error'], rows);
  console.log(`\n  Report saved: ${file}`);
}

module.exports = { plan, printPlan, apply, dangerous: true };
