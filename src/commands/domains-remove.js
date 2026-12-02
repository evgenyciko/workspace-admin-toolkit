// Removes secondary domains from Google Workspace and, optionally,
// the Google DNS records (MX, verification TXT, Google-only SPF) in Cloudflare.
const ui = require('../ui');
const dns = require('../dns');
const { SCOPES, directory } = require('../google');
const { Cloudflare, txtValue } = require('../cloudflare');
const { saveCsv } = require('../files');
const { explain, status, errMessage, withRetry } = require('../errors');

const GOOGLE_ONLY_SPF = /^v=spf1 include:_spf\.google\.com [~?-]all$/i;

function describe(record) {
  return `${record.type} ${txtValue(record)}`.slice(0, 80);
}

async function plan(cfg, { domains, cleanDns }) {
  const dir = directory(cfg, [SCOPES.domain]);
  const cf = cleanDns ? new Cloudflare(cfg.cfToken) : null;
  const items = [];

  for (const domain of domains) {
    const item = { domain, removeDomain: false, records: [], notes: [], skip: false };
    items.push(item);
    try {
      try {
        const res = await withRetry(() => dir.domains.get({ customer: 'my_customer', domainName: domain }));
        if (res.data.isPrimary) {
          item.skip = true;
          item.notes.push('This is the primary domain. Google does not allow removing it.');
          continue;
        }
        item.removeDomain = true;
      } catch (err) {
        if (status(err) !== 404) throw err;
        item.notes.push('Not in Google Workspace.');
      }

      if (cf) {
        const zone = await cf.findZone(domain);
        if (!zone) item.notes.push('Not in your Cloudflare account, so no DNS cleanup.');
        else {
          item.zoneId = zone.id;
          const records = await cf.listRecords(zone.id, { name: domain });
          for (const r of records) {
            const value = txtValue(r).replace(/\s+/g, ' ').trim();
            if (r.type === 'MX' && dns.isGoogleMx(r.content)) item.records.push(r);
            else if (r.type === 'TXT' && value.startsWith('google-site-verification=')) item.records.push(r);
            else if (r.type === 'TXT' && GOOGLE_ONLY_SPF.test(value)) item.records.push(r);
            else if (r.type === 'TXT' && /include:_spf\.google\.com/i.test(value))
              item.notes.push('SPF also lists other services, so it is kept. Remove include:_spf.google.com from it by hand.');
          }
        }
      }
    } catch (err) {
      item.skip = true;
      item.error = explain(err);
    }
  }
  return { items };
}

function printPlan(p) {
  let count = 0;
  for (const item of p.items) {
    ui.title(item.domain);
    if (item.error) {
      ui.fail(item.error.message);
      if (item.error.hint) ui.hint(item.error.hint);
      continue;
    }
    item.notes.forEach((n) => (item.skip ? ui.fail(n) : ui.info(n)));
    if (item.skip) continue;
    if (item.removeDomain) ui.todo(ui.red('Remove the domain from Google Workspace'));
    item.records.forEach((r) => ui.todo(`Delete DNS record: ${describe(r)}`));
    const n = (item.removeDomain ? 1 : 0) + item.records.length;
    if (n === 0) ui.ok('Nothing to remove.');
    count += n;
  }
  return count;
}

async function apply(cfg, p) {
  const dir = directory(cfg, [SCOPES.domain]);
  const cf = p.items.some((i) => i.records.length) ? new Cloudflare(cfg.cfToken) : null;
  const rows = [];

  for (const item of p.items) {
    if (item.skip || (!item.removeDomain && item.records.length === 0)) {
      rows.push([item.domain, 'skipped', item.error?.message || item.notes.join(' | ')]);
      continue;
    }
    ui.title(item.domain);
    try {
      if (item.removeDomain) {
        try {
          await withRetry(() => dir.domains.delete({ customer: 'my_customer', domainName: item.domain }));
          ui.ok('Removed from Google Workspace');
        } catch (err) {
          if (/in use|has users|users exist|aliases/i.test(errMessage(err))) {
            throw new Error(`${errMessage(err)} (move or delete the users, groups and aliases on this domain first; "Remove email aliases" can do the aliases)`);
          }
          throw err;
        }
      }
      for (const r of item.records) {
        await cf.deleteRecord(item.zoneId, r.id);
        ui.ok(`Deleted ${describe(r)}`);
      }
      rows.push([item.domain, 'done', '']);
    } catch (err) {
      const { message, hint } = explain(err);
      ui.fail(message);
      if (hint) ui.hint(hint);
      rows.push([item.domain, 'failed', message]);
    }
  }
  const file = saveCsv(cfg.root, 'domains-remove', ['domain', 'result', 'note'], rows);
  console.log(`\n  Report saved: ${file}`);
}

module.exports = { plan, printPlan, apply, dangerous: true };
