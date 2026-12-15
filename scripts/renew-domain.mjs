// Renew the DNSHE free subdomain before it expires.
// DNSHE opens a 185-day renewal window; run daily/weekly and this is a no-op
// until the window opens. Secrets stay in GitHub Actions, never in the repo.
const API = process.env.DNSHE_API_URL || 'https://api005.dnshe.com/index.php?m=domain_hub';
const KEY = process.env.DNSHE_API_KEY || '';
const SECRET = process.env.DNSHE_API_SECRET || '';
const DOMAIN = process.env.DNSHE_DOMAIN || 'tool.example.com';
const WINDOW_DAYS = Number(process.env.DNSHE_RENEW_WINDOW_DAYS || 185);

if (!KEY || !SECRET) {
  console.error('Missing DNSHE_API_KEY / DNSHE_API_SECRET');
  process.exit(1);
}

async function api(endpoint, action, init = {}) {
  const url = `${API}&endpoint=${encodeURIComponent(endpoint)}&action=${encodeURIComponent(action)}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      'X-API-Key': KEY,
      'X-API-Secret': SECRET,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`DNSHE returned non-JSON (HTTP ${res.status})`); }
  return { res, data };
}

const list = await api('subdomains', 'list');
if (!list.res.ok || !list.data?.success) {
  console.error(`List failed: HTTP ${list.res.status} ${list.data?.error || list.data?.message || ''}`);
  process.exit(1);
}
const item = (list.data.subdomains || []).find((x) => x.full_domain === DOMAIN);
if (!item) {
  console.error(`Domain not found in DNSHE account: ${DOMAIN}`);
  process.exit(1);
}

const expires = new Date(String(item.expires_at).replace(' ', 'T') + (String(item.expires_at).includes('Z') ? '' : 'Z'));
if (Number.isNaN(expires.getTime())) {
  console.error(`Cannot parse expires_at: ${item.expires_at}`);
  process.exit(1);
}
const days = (expires.getTime() - Date.now()) / 86400000;
console.log(`${DOMAIN}: expires ${item.expires_at} (${days.toFixed(1)} days), window ${WINDOW_DAYS} days`);

if (days > WINDOW_DAYS) {
  console.log('Not in renewal window yet; nothing to do.');
  process.exit(0);
}

const renew = await api('subdomains', 'renew', {
  method: 'POST',
  body: JSON.stringify({ subdomain_id: item.id }),
});
if (!renew.res.ok || !renew.data?.success) {
  const code = renew.data?.error_code || '';
  if (code === 'renewal_not_yet_available') {
    console.log(`Still outside the window: ${renew.data?.message || ''}`);
    process.exit(0);
  }
  console.error(`Renew failed: HTTP ${renew.res.status} ${renew.data?.error || renew.data?.message || ''}`);
  process.exit(1);
}
console.log(`Renewed ${DOMAIN}; new expiry: ${renew.data.new_expires_at || renew.data.expires_at || 'unknown'}`);
