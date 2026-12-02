const fs = require('fs');
const path = require('path');

const DOMAIN_RE = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cleanDomain = (s) =>
  s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').replace(/\.$/, '');

// Splits text on spaces, commas, semicolons and new lines. Ignores # comments.
function splitList(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*/, ''))
    .join(' ')
    .split(/[\s,;]+/)
    .filter(Boolean);
}

function readListFile(root, file) {
  const full = path.resolve(root, file);
  if (!fs.existsSync(full)) throw new Error(`File not found: ${file}. Create it (one item per line) or type the items directly.`);
  return splitList(fs.readFileSync(full, 'utf8'));
}

function parseDomains(items) {
  const valid = [];
  const invalid = [];
  for (const item of items) {
    const d = cleanDomain(item);
    if (!d) continue;
    if (DOMAIN_RE.test(d)) {
      if (!valid.includes(d)) valid.push(d);
    } else invalid.push(item);
  }
  return { valid, invalid };
}

function parseEmails(items) {
  const valid = [];
  const invalid = [];
  for (const item of items) {
    const e = item.trim().toLowerCase();
    if (EMAIL_RE.test(e)) {
      if (!valid.includes(e)) valid.push(e);
    } else invalid.push(item);
  }
  return { valid, invalid };
}

// Saves rows as a CSV file in ./reports and returns its path.
function saveCsv(root, name, headers, rows) {
  const dir = path.join(root, 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const file = path.join(dir, `${name}-${stamp}.csv`);
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  fs.writeFileSync(file, [headers, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n', 'utf8');
  return path.relative(root, file);
}

module.exports = { splitList, readListFile, parseDomains, parseEmails, saveCsv };
