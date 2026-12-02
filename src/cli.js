#!/usr/bin/env node
const { loadEnv, getConfig } = require('./env');
const ui = require('./ui');
const { readListFile, splitList, parseDomains, parseEmails } = require('./files');
const { explain } = require('./errors');

const doctor = require('./commands/doctor');
const check = require('./commands/check');
const domainsList = require('./commands/domains-list');
const domainsAdd = require('./commands/domains-add');
const domainsRemove = require('./commands/domains-remove');
const aliasesRemove = require('./commands/aliases-remove');

const HELP = `
Google Workspace Admin Toolkit

Run without arguments for the easy menu:
  npm start                (or double-click start.bat on Windows)

Commands:
  doctor                                   Check your setup and say what to fix
  check   <domain...> | --file list.txt    Check email DNS (MX, SPF, DKIM, DMARC). No keys needed
  domains list                             List domains in Google Workspace
  domains add    <domain...> | --file f    Add domains + DNS records in Cloudflare
  domains remove <domain...> | --file f    Remove domains [--dns also cleans Google DNS records]
  aliases remove [--domain d] [--users f]  Remove email aliases (all, one domain, or listed users)

Changes are never made without --apply. Without it you get a preview (dry run).
Use --yes to skip the confirmation question (for scripts).
`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      positional.push(a);
      continue;
    }
    const [key, value] = a.slice(2).split('=');
    if (value !== undefined) flags[key] = value;
    else if (['file', 'users', 'domain'].includes(key)) flags[key] = argv[++i];
    else flags[key] = true;
  }
  return { positional, flags };
}

function domainsFrom(cfg, items, file) {
  const raw = items.length ? items : readListFile(cfg.root, file);
  const { valid, invalid } = parseDomains(raw);
  invalid.forEach((x) => ui.warn(`Ignored, not a domain: ${x}`));
  if (!valid.length) throw new Error('No domains given.');
  return valid;
}

function printError(err) {
  const { message, hint } = explain(err);
  ui.fail(message);
  if (hint) ui.hint(hint);
}

// Preview first, then confirm, then change. Used by every command that changes something.
async function runChange(cmd, cfg, input, { apply, yes }) {
  console.log(ui.dim('\n  Checking what needs to change. Nothing is changed yet...'));
  const p = await cmd.plan(cfg, input);
  const count = cmd.printPlan(p);
  console.log('');
  if (count === 0) return ui.info('Nothing to change.');

  if (!apply) {
    if (!ui.isInteractive()) return ui.info('Preview only, nothing was changed. Add --apply to make these changes.');
    if (!(await ui.confirm(`Make these ${count} change(s) now?`))) return ui.info('Cancelled. Nothing was changed.');
  }
  if (cmd.dangerous && !yes) {
    if (!ui.isInteractive()) throw new Error('This removes data. Add --yes to confirm.');
    const typed = await ui.ask(`  ${ui.yellow('This cannot be undone.')} Type ${ui.bold('yes')} to continue: `);
    if (typed.toLowerCase() !== 'yes') return ui.info('Cancelled. Nothing was changed.');
  }
  await cmd.apply(cfg, p);
}

async function runCommand(cfg, positional, flags) {
  const [group, action, ...rest] = positional;
  const opts = { apply: Boolean(flags.apply), yes: Boolean(flags.yes) };

  if (group === 'doctor') return doctor.run(cfg);
  if (group === 'check') return check.run(cfg, domainsFrom(cfg, [action, ...rest].filter(Boolean), flags.file || 'domains.txt'));
  if (group === 'domains' && action === 'list') return domainsList.run(cfg);
  if (group === 'domains' && action === 'add')
    return runChange(domainsAdd, cfg, domainsFrom(cfg, rest, flags.file || 'domains.txt'), opts);
  if (group === 'domains' && action === 'remove')
    return runChange(domainsRemove, cfg, { domains: domainsFrom(cfg, rest, flags.file || 'domains-remove.txt'), cleanDns: Boolean(flags.dns) }, opts);
  if (group === 'aliases' && action === 'remove') {
    const domain = flags.domain ? parseDomains([flags.domain]).valid[0] : null;
    if (flags.domain && !domain) throw new Error(`Not a domain: ${flags.domain}`);
    const users = flags.users ? parseEmails(readListFile(cfg.root, flags.users)).valid : null;
    return runChange(aliasesRemove, cfg, { domain, users }, opts);
  }
  console.log(HELP);
}

async function askDomains(cfg, defaultFile) {
  const answer = await ui.ask(`  Type the domain(s), separated by spaces.\n  Or press Enter to read them from ${ui.bold(defaultFile)}: `);
  return domainsFrom(cfg, answer ? splitList(answer) : [], defaultFile);
}

async function menu() {
  for (;;) {
    loadEnv(true);
    const cfg = getConfig();
    console.log(`
${ui.bold(ui.cyan('  Google Workspace Admin Toolkit'))}

  1  Check my setup
  2  Check email DNS of a domain ${ui.dim('(no login needed)')}
  3  List domains in Google Workspace
  4  Add domains ${ui.dim('(Workspace + Cloudflare DNS)')}
  5  Remove domains
  6  Remove email aliases
  0  Exit
`);
    const choice = await ui.ask('  Choose a number: ');
    if (choice === '0' || choice.toLowerCase() === 'q' || choice.toLowerCase() === 'exit') return;
    try {
      if (choice === '1') await doctor.run(cfg);
      else if (choice === '2') await check.run(cfg, await askDomains(cfg, 'domains.txt'));
      else if (choice === '3') await domainsList.run(cfg);
      else if (choice === '4') await runChange(domainsAdd, cfg, await askDomains(cfg, 'domains.txt'), {});
      else if (choice === '5') {
        const domains = await askDomains(cfg, 'domains-remove.txt');
        const cleanDns = cfg.cfToken ? await ui.confirm('  Also delete the Google DNS records in Cloudflare?') : false;
        await runChange(domainsRemove, cfg, { domains, cleanDns }, {});
      } else if (choice === '6') {
        const answer = await ui.ask('  Remove aliases of ONE domain only? Type the domain, or press Enter for all domains: ');
        const domain = answer ? parseDomains([answer]).valid[0] : null;
        if (answer && !domain) throw new Error(`Not a domain: ${answer}`);
        await runChange(aliasesRemove, cfg, { domain, users: null }, {});
      } else {
        ui.warn('Please type a number from the menu.');
        continue;
      }
    } catch (err) {
      printError(err);
    }
    await ui.ask(ui.dim('\n  Press Enter to go back to the menu...'));
  }
}

async function main() {
  loadEnv();
  const { positional, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || flags.h || positional[0] === 'help') return console.log(HELP);
  if (positional.length === 0) return menu();
  await runCommand(getConfig(), positional, flags);
}

main()
  .catch((err) => {
    printError(err);
    process.exitCode = 1;
  })
  .finally(() => ui.close());
