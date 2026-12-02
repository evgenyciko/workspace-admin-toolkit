// Adds domains to Google Workspace and sets up their DNS in Cloudflare:
// ownership TXT, MX, SPF and DMARC. Safe to run again: finished steps are skipped.
const ui = require('../ui');
const dns = require('../dns');
const { SCOPES, directory, siteVerification } = require('../google');
const { Cloudflare, txtValue } = require('../cloudflare');
const { saveCsv } = require('../files');
const { explain, status, errMessage, withRetry, sleep } = require('../errors');

const GOOGLE_MX = 'smtp.google.com';
const GOOGLE_SPF = 'v=spf1 include:_spf.google.com ~all';
const DMARC = 'v=DMARC1; p=none';
const WAIT_TRIES = 10;
const WAIT_SECONDS = 6;

const LABELS = {
  'add-domain': 'Add the domain to Google Workspace',
  verify: 'Add a TXT record and verify ownership',
  mx: `Add MX record ${GOOGLE_MX} (Google receives email)`,
  spf: `Add SPF record: ${GOOGLE_SPF}`,
  dmarc: `Add DMARC record: ${DMARC} (monitoring only, blocks nothing)`,
};

async function getWorkspaceDomain(dir, domain) {
  try {
    const res = await withRetry(() => dir.domains.get({ customer: 'my_customer', domainName: domain }));
    return { exists: true, verified: Boolean(res.data.verified) };
  } catch (err) {
    if (status(err) === 404) return { exists: false, verified: false };
    throw err;
  }
}

async function plan(cfg, domains) {
  const dir = directory(cfg, [SCOPES.domain]);
  const cf = new Cloudflare(cfg.cfToken);
  const items = [];

  for (const domain of domains) {
    const item = { domain, actions: [], notes: [], skip: false };
    items.push(item);
    try {
      const zone = await cf.findZone(domain);
      if (!zone) {
        item.skip = true;
        item.notes.push('Not found in your Cloudflare account. Add the domain to Cloudflare first.');
        continue;
      }
      item.zoneId = zone.id;
      item.ws = await getWorkspaceDomain(dir, domain);

      const records = await cf.listRecords(zone.id, { name: domain });
      const mx = records.filter((r) => r.type === 'MX');
      const spf = records.filter((r) => r.type === 'TXT').map(txtValue).filter((t) => /^v=spf1/i.test(t));
      const dmarc = (await cf.listRecords(zone.id, { name: `_dmarc.${domain}`, type: 'TXT' })).map(txtValue);

      if (!item.ws.exists) item.actions.push('add-domain');
      if (!item.ws.verified) item.actions.push('verify');

      if (!mx.some((r) => dns.isGoogleMx(r.content))) {
        if (mx.length) {
          item.notes.push(`Has ${mx.length} MX record(s) of another email provider, so Google MX is NOT added and current email keeps working. Delete the old MX records yourself when you are ready to switch.`);
        } else item.actions.push('mx');
      }

      if (spf.length === 0) item.actions.push('spf');
      else if (spf.length > 1) item.notes.push('Has more than one SPF record. Merge them into one record by hand.');
      else if (!/(include:|redirect=)_spf\.google\.com/i.test(spf[0])) item.notes.push('SPF exists but does not include Google. Edit it by hand: add include:_spf.google.com before ~all.');

      if (!dmarc.some((t) => /^v=DMARC1/i.test(t))) item.actions.push('dmarc');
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
    item.notes.forEach((n) => (item.skip ? ui.fail(n) : ui.warn(n)));
    if (item.skip) continue;
    if (item.actions.length === 0) ui.ok('Already set up. Nothing to do.');
    item.actions.forEach((a) => ui.todo(LABELS[a]));
    count += item.actions.length;
  }
  return count;
}

async function addTxtIfMissing(cf, zoneId, name, value) {
  const existing = (await cf.listRecords(zoneId, { name, type: 'TXT' })).map(txtValue);
  if (!existing.includes(value)) await cf.addRecord(zoneId, { type: 'TXT', name, content: value });
}

async function waitUntilLive(sv, item) {
  let verified = item.ws.verified;
  let mxLive = !item.actions.includes('mx');
  for (let attempt = 1; attempt <= WAIT_TRIES && !(verified && mxLive); attempt++) {
    process.stdout.write(`  ${ui.dim(`· Waiting for DNS (${attempt}/${WAIT_TRIES})...`)}\r`);
    await sleep(WAIT_SECONDS * 1000);
    if (!verified) {
      try {
        await sv.webResource.insert({
          verificationMethod: 'DNS_TXT',
          requestBody: { site: { type: 'INET_DOMAIN', identifier: item.domain } },
        });
        verified = true;
      } catch {
        /* not visible to Google yet */
      }
    }
    if (!mxLive) {
      try {
        mxLive = (await dns.mx(item.domain)).some(dns.isGoogleMx);
      } catch {
        /* try again next round */
      }
    }
  }
  process.stdout.write(' '.repeat(50) + '\r');
  return { verified, mxLive };
}

async function apply(cfg, p) {
  const dir = directory(cfg, [SCOPES.domain]);
  const sv = siteVerification(cfg);
  const cf = new Cloudflare(cfg.cfToken);
  const rows = [];
  let pending = 0;

  for (const item of p.items) {
    if (item.skip || item.actions.length === 0) {
      rows.push([item.domain, item.skip ? 'skipped' : 'already done', item.error?.message || item.notes.join(' | ')]);
      continue;
    }
    ui.title(item.domain);
    try {
      if (item.actions.includes('add-domain')) {
        try {
          await withRetry(() => dir.domains.insert({ customer: 'my_customer', requestBody: { domainName: item.domain } }));
          ui.ok('Added to Google Workspace');
        } catch (err) {
          if (status(err) === 409 || /already exists|duplicate/i.test(errMessage(err))) ui.info('Already in Google Workspace');
          else throw err;
        }
      }
      if (item.actions.includes('verify')) {
        const res = await withRetry(() =>
          sv.webResource.getToken({
            requestBody: { site: { type: 'INET_DOMAIN', identifier: item.domain }, verificationMethod: 'DNS_TXT' },
          })
        );
        await addTxtIfMissing(cf, item.zoneId, item.domain, res.data.token);
        ui.ok('Verification TXT record added');
      }
      if (item.actions.includes('mx')) {
        await cf.addRecord(item.zoneId, { type: 'MX', name: item.domain, content: GOOGLE_MX, priority: 1 });
        ui.ok('MX record added');
      }
      if (item.actions.includes('spf')) {
        await addTxtIfMissing(cf, item.zoneId, item.domain, GOOGLE_SPF);
        ui.ok('SPF record added');
      }
      if (item.actions.includes('dmarc')) {
        await addTxtIfMissing(cf, item.zoneId, `_dmarc.${item.domain}`, DMARC);
        ui.ok('DMARC record added');
      }

      const { verified, mxLive } = await waitUntilLive(sv, item);
      verified ? ui.ok('Ownership verified') : ui.warn('Ownership not verified yet (DNS still spreading)');
      if (item.actions.includes('mx')) mxLive ? ui.ok('MX is live') : ui.warn('MX not visible yet (DNS still spreading)');
      const done = verified && mxLive;
      if (!done) pending++;
      rows.push([item.domain, done ? 'done' : 'pending', done ? '' : 'DNS still spreading. Run "Add domains" again later.']);
    } catch (err) {
      const { message, hint } = explain(err);
      ui.fail(message);
      if (hint) ui.hint(hint);
      rows.push([item.domain, 'failed', message]);
    }
  }

  const file = saveCsv(cfg.root, 'domains-add', ['domain', 'result', 'note'], rows);
  console.log(`\n  Report saved: ${file}`);
  if (pending) ui.warn(`${pending} domain(s) still waiting for DNS. This can take up to 1 hour. Run "Add domains" again with the same list: finished steps are skipped.`);
}

module.exports = { plan, printPlan, apply, dangerous: false };
