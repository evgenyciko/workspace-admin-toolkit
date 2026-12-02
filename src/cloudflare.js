const API = 'https://api.cloudflare.com/client/v4';

// Cloudflare may return TXT values wrapped in quotes.
const txtValue = (record) => String(record.content || '').replace(/^"|"$/g, '').replace(/"\s+"/g, '');

class Cloudflare {
  constructor(token) {
    if (!token) throw new Error('CF_API_TOKEN is empty in .env. It is needed to add or remove DNS records.');
    this.token = token;
  }

  async request(method, url, body) {
    const res = await fetch(API + url, {
      method,
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      /* empty body */
    }
    if (!res.ok || data.success === false) {
      throw new Error(`Cloudflare: ${data.errors?.[0]?.message || `HTTP ${res.status}`}`);
    }
    return data;
  }

  async countZones() {
    const data = await this.request('GET', '/zones?per_page=1');
    return data.result_info?.total_count ?? 0;
  }

  // Finds the zone for a domain or subdomain (sub.example.com -> example.com).
  async findZone(domain) {
    const parts = domain.split('.');
    for (let i = 0; i < parts.length - 1; i++) {
      const name = parts.slice(i).join('.');
      const data = await this.request('GET', `/zones?name=${encodeURIComponent(name)}`);
      if (data.result?.length) return data.result[0];
    }
    return null;
  }

  async listRecords(zoneId, filter = {}) {
    const records = [];
    let page = 1;
    let pages = 1;
    do {
      const query = new URLSearchParams({ ...filter, per_page: '100', page: String(page) });
      const data = await this.request('GET', `/zones/${zoneId}/dns_records?${query}`);
      records.push(...(data.result || []));
      pages = data.result_info?.total_pages || 1;
      page++;
    } while (page <= pages);
    return records;
  }

  addRecord(zoneId, record) {
    return this.request('POST', `/zones/${zoneId}/dns_records`, { ttl: 1, ...record });
  }

  deleteRecord(zoneId, recordId) {
    return this.request('DELETE', `/zones/${zoneId}/dns_records/${recordId}`);
  }
}

module.exports = { Cloudflare, txtValue };
