// Read-only email DNS check (MX, SPF, DKIM, DMARC). Needs no login or keys.
const ui = require('../ui');
const dns = require('../dns');
const { saveCsv } = require('../files');
const { explain } = require('../errors');

async function checkDomain(domain) {
  const [mx, txt, dmarc, dkim] = await Promise.all([
    dns.mx(domain),
    dns.txt(domain),
    dns.txt(`_dmarc.${domain}`),
    dns.txt(`google._domainkey.${domain}`),
  ]);
  const usesGoogle = mx.some(dns.isGoogleMx);
  const results = [];

  if (usesGoogle) results.push(['MX', 'ok', 'Points to Google']);
  else if (mx.length) results.push(['MX', 'warn', `Points to another provider (${mx[0].replace(/^\d+\s+/, '')})`]);
  else results.push(['MX', 'fail', 'No MX record: this domain cannot receive email']);

  const spf = txt.filter((t) => /^v=spf1/i.test(t));
  if (spf.length === 0) results.push(['SPF', 'fail', 'Missing. For Google add: v=spf1 include:_spf.google.com ~all']);
  else if (spf.length > 1) results.push(['SPF', 'fail', `${spf.length} SPF records found. Only one is allowed: merge them`]);
  else if (usesGoogle && !/(include:|redirect=)_spf\.google\.com/i.test(spf[0])) results.push(['SPF', 'fail', 'Does not include Google. Add include:_spf.google.com']);
  else results.push(['SPF', 'ok', spf[0]]);

  if (dkim.some((t) => /p=/.test(t))) results.push(['DKIM', 'ok', 'Google DKIM key found']);
  else if (usesGoogle) results.push(['DKIM', 'fail', 'Not found at selector "google". Turn it on: Admin console > Gmail > Authenticate email']);
  else results.push(['DKIM', 'warn', 'No Google DKIM (selector "google"). Check with your email provider']);

  const dm = dmarc.find((t) => /^v=DMARC1/i.test(t));
  if (!dm) results.push(['DMARC', 'fail', 'Missing. Start with: v=DMARC1; p=none']);
  else {
    const policy = (dm.match(/;\s*p=(\w+)/i) || [])[1] || '?';
    results.push(['DMARC', policy === 'none' ? 'warn' : 'ok', `Policy p=${policy}${policy === 'none' ? ' (monitoring only)' : ''}`]);
  }
  return results;
}

async function run(cfg, domains) {
  const rows = [];
  for (const domain of domains) {
    ui.title(domain);
    try {
      const results = await checkDomain(domain);
      for (const [name, state, text] of results) {
        const line = `${name.padEnd(6)} ${text}`;
        if (state === 'ok') ui.ok(line);
        else if (state === 'warn') ui.warn(line);
        else ui.fail(line);
      }
      const problems = results.filter((r) => r[1] === 'fail').length;
      rows.push([domain, ...results.map((r) => r[1]), problems ? `${problems} problem(s)` : 'good', results.map((r) => `${r[0]}: ${r[2]}`).join(' | ')]);
    } catch (err) {
      const { message, hint } = explain(err);
      ui.fail(message);
      if (hint) ui.hint(hint);
      rows.push([domain, '', '', '', '', 'error', message]);
    }
  }
  const file = saveCsv(cfg.root, 'dns-check', ['domain', 'mx', 'spf', 'dkim', 'dmarc', 'verdict', 'details'], rows);
  console.log(`\n  Report saved: ${file}`);
}

module.exports = { run, checkDomain };
