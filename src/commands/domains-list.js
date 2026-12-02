const ui = require('../ui');
const { SCOPES, directory } = require('../google');
const { saveCsv } = require('../files');
const { withRetry } = require('../errors');

async function run(cfg) {
  const dir = directory(cfg, [SCOPES.domain]);
  const res = await withRetry(() => dir.domains.list({ customer: 'my_customer' }));
  const domains = res.data.domains || [];
  ui.title(`Domains in Google Workspace (${domains.length})`);
  if (domains.length === 0) return ui.info('No domains found.');

  const rows = domains
    .map((d) => [
      d.domainName,
      d.isPrimary ? 'primary' : 'secondary',
      d.verified ? 'verified' : 'NOT verified',
      d.creationTime ? new Date(Number(d.creationTime)).toISOString().slice(0, 10) : '',
    ])
    .sort((a, b) => (a[1] === 'primary' ? -1 : b[1] === 'primary' ? 1 : a[0].localeCompare(b[0])));
  ui.table(['Domain', 'Type', 'Status', 'Added'], rows);

  const file = saveCsv(cfg.root, 'domains', ['domain', 'type', 'status', 'added'], rows);
  console.log(`\n  Report saved: ${file}`);
}

module.exports = { run };
