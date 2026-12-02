const readline = require('readline');

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const green = paint(32);
const red = paint(31);
const yellow = paint(33);
const cyan = paint(36);
const bold = paint(1);
const dim = paint(2);

// Lines are queued, so answers typed (or pasted) ahead of the question are not lost.
let rl = null;
let closed = false;
const queued = [];
const waiting = [];

function isInteractive() {
  return Boolean(process.stdin.isTTY);
}

function init() {
  if (rl) return;
  rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on('line', (line) => (waiting.length ? waiting.shift()(line) : queued.push(line)));
  rl.on('close', () => {
    closed = true;
    while (waiting.length) waiting.shift()(null);
  });
}

async function ask(question) {
  init();
  rl.setPrompt(question);
  rl.prompt();
  let line = queued.length ? queued.shift() : closed ? null : await new Promise((resolve) => waiting.push(resolve));
  if (line === null) throw new Error('No more input.');
  if (!isInteractive()) process.stdout.write('\n');
  return line.trim();
}

async function confirm(question, defaultYes = false) {
  const answer = (await ask(`${question} ${defaultYes ? '(Y/n)' : '(y/N)'} `)).toLowerCase();
  if (!answer) return defaultYes;
  return answer === 'y' || answer === 'yes';
}

function close() {
  if (rl) rl.close();
  rl = null;
}

const title = (s) => console.log(`\n${bold(cyan(s))}`);
const ok = (s) => console.log(`  ${green('✓')} ${s}`);
const fail = (s) => console.log(`  ${red('✗')} ${s}`);
const warn = (s) => console.log(`  ${yellow('!')} ${s}`);
const info = (s) => console.log(`  ${dim('·')} ${s}`);
const todo = (s) => console.log(`  ${cyan('+')} ${s}`);
const hint = (s) => console.log(`    ${dim('→ ' + s)}`);

function table(headers, rows) {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length)));
  const line = (r) => '  ' + r.map((v, i) => String(v ?? '').padEnd(widths[i])).join('   ');
  console.log(bold(line(headers)));
  rows.forEach((r) => console.log(line(r)));
}

module.exports = {
  green, red, yellow, cyan, bold, dim,
  ask, confirm, close, isInteractive,
  title, ok, fail, warn, info, todo, hint, table,
};
