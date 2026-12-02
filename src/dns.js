// Public DNS lookups over HTTPS (Google first, Cloudflare as backup).
// Bypasses the local DNS cache, so new records show up as soon as they are live.
const RESOLVERS = ['https://dns.google/resolve', 'https://cloudflare-dns.com/dns-query'];
const TYPE_CODES = { MX: 15, TXT: 16 };

async function resolve(name, type) {
  let lastError;
  for (const base of RESOLVERS) {
    try {
      const url = `${base}?name=${encodeURIComponent(name)}&type=${type}`;
      const res = await fetch(url, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return (data.Answer || []).filter((a) => a.type === TYPE_CODES[type]).map((a) => a.data);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`DNS lookup failed for ${name}: ${lastError?.message}`);
}

async function txt(name) {
  const values = await resolve(name, 'TXT');
  return values.map((v) => v.replace(/^"|"$/g, '').replace(/"\s*"/g, ''));
}

async function mx(name) {
  const values = await resolve(name, 'MX');
  return values.map((v) => v.toLowerCase().replace(/\.$/, ''));
}

const isGoogleMx = (value) => /(^|\s|\.)google(mail)?\.com\.?$/i.test(String(value).trim());

module.exports = { txt, mx, isGoogleMx };
