/**
 * One OSINT Dashboard — Cloudflare Worker Proxy
 * Free-tier deployable GET-only proxy with strict allowlist, private IP blocking,
 * 2 MB streaming size limit, 10s timeout, and CORS restricted to your origin.
 *
 * Environment variables (optional, configure in Cloudflare Dashboard -> Settings -> Variables):
 *   ALLOWED_ORIGIN  e.g. https://username.github.io or https://one-osint.pages.dev
 */

const ALLOWLIST_HOSTS = new Set([
  'rdap.org',
  'dns.google',
  'crt.sh',
  'web.archive.org',
  'internetdb.shodan.io',
  'raw.githubusercontent.com',
]);

const WMN_DATA_URL =
  'https://raw.githubusercontent.com/WebBreacher/WhatsMyName/main/wmn-data.json';

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_SITE_BYTES = 256 * 1024; // 256 KB per profile check
const DEFAULT_TIMEOUT_MS = 10000;
const MAX_TIMEOUT_MS = 15000;

let cachedWmn = null;
let cachedWmnAt = 0;

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env && env.ALLOWED_ORIGIN ? String(env.ALLOWED_ORIGIN) : '').trim();

  const headers = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-hibp-key',
    'Access-Control-Max-Age': '86400',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };

  if (allowed) {
    if (origin === allowed) {
      headers['Access-Control-Allow-Origin'] = allowed;
      headers['Vary'] = 'Origin';
    }
  } else if (origin) {
    try {
      const parsed = new URL(origin);
      const isLocal =
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1';
      if (parsed.protocol === 'https:' || isLocal) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Vary'] = 'Origin';
      }
    } catch {
      // ignore invalid Origin
    }
  }

  return headers;
}

function isIpv4Private(host) {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return true;
  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isForbiddenHost(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.arpa')
  ) {
    return true;
  }
  if (isIpv4Private(lower)) return true;
  if (lower.includes(':')) {
    if (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('ff') ||
      lower.startsWith('::ffff:')
    ) {
      return true;
    }
  }
  return false;
}

function isAllowedRdapHost(hostname) {
  const lower = hostname.toLowerCase();
  if (isForbiddenHost(lower)) return false;
  return (
    ALLOWLIST_HOSTS.has(lower) ||
    lower.startsWith('rdap.') ||
    lower.includes('.rdap.')
  );
}

function validateUrl(raw) {
  const u = new URL(raw);
  if (u.protocol !== 'https:') throw new Error('HTTPS_ONLY');
  if (u.username || u.password) throw new Error('CREDENTIALS_FORBIDDEN');
  if (u.port && u.port !== '443') throw new Error('PORT_FORBIDDEN');
  if (isForbiddenHost(u.hostname)) throw new Error('FORBIDDEN_HOST');
  return u;
}

async function readStreamWithLimit(response, maxBytes) {
  const len = Number(response.headers.get('content-length') || 0);
  if (len > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('RESPONSE_TOO_LARGE');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function safeFetch(initialUrl, timeoutMs, maxBytes, checkHost, extraHeaders = {}, maxHops = 3) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let current = initialUrl;
    for (let hop = 0; hop <= maxHops; hop++) {
      const parsed = validateUrl(current);
      if (!checkHost(parsed.hostname.toLowerCase())) {
        throw new Error('HOST_NOT_ALLOWED');
      }
      const resp = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'OneOSINTWorker/1.0',
          Accept: 'application/json, text/plain;q=0.9, text/html;q=0.8, */*;q=0.5',
          ...extraHeaders,
        },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc || hop === maxHops) {
          return { status: resp.status, text: '', contentType: 'text/plain' };
        }
        current = new URL(loc, parsed).toString();
        continue;
      }
      const text = await readStreamWithLimit(resp, maxBytes);
      return {
        status: resp.status,
        text,
        contentType: resp.headers.get('content-type') || 'text/plain; charset=utf-8',
      };
    }
    throw new Error('TOO_MANY_REDIRECTS');
  } finally {
    clearTimeout(timer);
  }
}

async function loadWmn() {
  if (cachedWmn && Date.now() - cachedWmnAt < 3600 * 1000) return cachedWmn;
  const res = await safeFetch(
    WMN_DATA_URL,
    DEFAULT_TIMEOUT_MS,
    MAX_RESPONSE_BYTES,
    (h) => h === 'raw.githubusercontent.com'
  );
  if (res.status !== 200) throw new Error('WMN_UNAVAILABLE');
  const parsed = JSON.parse(res.text);
  cachedWmn = (parsed.sites || []).filter(
    (s) =>
      s &&
      s.valid !== false &&
      !s.post_body &&
      typeof s.uri_check === 'string' &&
      s.uri_check.startsWith('https://') &&
      s.uri_check.includes('{account}')
  );
  cachedWmnAt = Date.now();
  return cachedWmn;
}

function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

export default {
  async fetch(request, env) {
    const cors = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED', message: 'Only GET requests are supported.' }, 405, cors);
    }

    const reqUrl = new URL(request.url);
    const timeoutRaw = Number(reqUrl.searchParams.get('timeout') || DEFAULT_TIMEOUT_MS);
    const timeoutMs = Math.max(2000, Math.min(MAX_TIMEOUT_MS, Number.isFinite(timeoutRaw) ? timeoutRaw : DEFAULT_TIMEOUT_MS));

    if (reqUrl.pathname === '/' || reqUrl.pathname === '/api/health') {
      return jsonResponse({ ok: true, service: 'one-osint-worker', allowlist: [...ALLOWLIST_HOSTS] }, 200, cors);
    }

    if (reqUrl.pathname === '/api/proxy') {
      const targetRaw = reqUrl.searchParams.get('url') || '';
      if (!targetRaw) return jsonResponse({ error: 'MISSING_URL', message: 'Missing url parameter.' }, 400, cors);

      let initialHost = '';
      try {
        const parsed = validateUrl(targetRaw);
        initialHost = parsed.hostname.toLowerCase();
        if (!ALLOWLIST_HOSTS.has(initialHost)) {
          return jsonResponse({ error: 'HOST_NOT_ALLOWED', message: 'Host is not in allowlist.' }, 403, cors);
        }
      } catch (e) {
        return jsonResponse({ error: e.message || 'INVALID_URL' }, 400, cors);
      }

      try {
        const checkHost = initialHost === 'rdap.org' ? isAllowedRdapHost : (h) => h === initialHost;
        const result = await safeFetch(targetRaw, timeoutMs, MAX_RESPONSE_BYTES, checkHost, {}, initialHost === 'rdap.org' ? 3 : 2);
        return new Response(result.text, {
          status: result.status,
          headers: {
            'Content-Type': result.contentType.includes('json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
            ...cors,
          },
        });
      } catch (e) {
        const code = e.name === 'AbortError' ? 'TIMEOUT' : e.message || 'UPSTREAM_UNAVAILABLE';
        const status = code === 'TIMEOUT' ? 504 : code === 'RESPONSE_TOO_LARGE' ? 413 : code === 'HOST_NOT_ALLOWED' ? 403 : 502;
        return jsonResponse({ error: code }, status, cors);
      }
    }

    if (reqUrl.pathname === '/api/wmn/meta') {
      try {
        const sites = await loadWmn();
        const categories = {};
        for (const s of sites) {
          const cat = (s.cat || 'misc').toLowerCase();
          categories[cat] = (categories[cat] || 0) + 1;
        }
        return jsonResponse({ totalSites: sites.length, categories, fetchedAt: cachedWmnAt, source: WMN_DATA_URL }, 200, cors);
      } catch {
        return jsonResponse({ error: 'WMN_UNAVAILABLE' }, 502, cors);
      }
    }

    if (reqUrl.pathname === '/api/username-check') {
      const username = (reqUrl.searchParams.get('username') || '').trim();
      if (!/^[a-zA-Z0-9._-]{2,64}$/.test(username)) {
        return jsonResponse({ error: 'INVALID_USERNAME' }, 400, cors);
      }
      const category = (reqUrl.searchParams.get('category') || 'priority').toLowerCase();
      const offset = Math.max(0, parseInt(reqUrl.searchParams.get('offset') || '0', 10) || 0);
      const limit = Math.min(20, Math.max(1, parseInt(reqUrl.searchParams.get('limit') || '16', 10) || 16));

      try {
        const sites = await loadWmn();
        const filtered =
          category === 'all' || category === 'priority'
            ? sites
            : sites.filter((s) => (s.cat || '').toLowerCase() === category);
        const batch = filtered.slice(offset, offset + limit);
        const enc = encodeURIComponent(username);

        const results = await Promise.all(
          batch.map(async (site) => {
            const started = Date.now();
            const checkUrl = site.uri_check.replaceAll('{account}', enc);
            const prettyUrl = (site.uri_pretty || site.uri_check).replaceAll('{account}', enc);
            try {
              const r = await safeFetch(checkUrl, Math.min(5000, timeoutMs), MAX_SITE_BYTES, (h) => !isForbiddenHost(h), site.headers || {}, 2);
              const eMatch = r.status === site.e_code && (!site.e_string || r.text.includes(site.e_string));
              const mMatch = Boolean(site.m_string) && r.text.includes(site.m_string);
              let status = 'unknown';
              if (r.status === 429 || r.status === 403 || r.status === 503) status = 'blocked';
              else if (eMatch && !mMatch) status = 'found';
              else if (r.status === site.m_code || mMatch || r.status === 404 || r.status === 410) status = 'not_found';
              return { name: site.name, category: site.cat || 'misc', url: prettyUrl, checkUrl, status, httpStatus: r.status, elapsedMs: Date.now() - started };
            } catch {
              return { name: site.name, category: site.cat || 'misc', url: prettyUrl, checkUrl, status: 'blocked', httpStatus: 0, elapsedMs: Date.now() - started };
            }
          })
        );

        return jsonResponse({ username, category, offset, limit, totalInCategory: filtered.length, hasMore: offset + batch.length < filtered.length, results }, 200, cors);
      } catch {
        return jsonResponse({ error: 'WMN_UNAVAILABLE' }, 502, cors);
      }
    }

    if (reqUrl.pathname === '/api/hibp') {
      const apiKey = request.headers.get('x-hibp-key') || '';
      const email = (reqUrl.searchParams.get('email') || '').trim();
      if (!apiKey.trim()) return jsonResponse({ error: 'NO_KEY' }, 400, cors);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return jsonResponse({ error: 'INVALID_EMAIL' }, 400, cors);

      try {
        const res = await safeFetch(
          `https://haveibeenpwned.com/api/v3/breachedaccount/${encodeURIComponent(email)}?truncateResponse=false`,
          timeoutMs,
          MAX_RESPONSE_BYTES,
          (h) => h === 'haveibeenpwned.com',
          { 'hibp-api-key': apiKey.trim(), 'user-agent': 'OneOSINTWorker/1.0' },
          1
        );
        if (res.status === 404) return jsonResponse({ status: 'clean', breaches: [] }, 200, cors);
        if (res.status === 401 || res.status === 403) return jsonResponse({ error: 'INVALID_KEY' }, res.status, cors);
        if (res.status === 429) return jsonResponse({ error: 'RATE_LIMIT' }, 429, cors);
        return jsonResponse({ status: 'breached', breaches: JSON.parse(res.text) }, 200, cors);
      } catch {
        return jsonResponse({ error: 'UPSTREAM_UNAVAILABLE' }, 502, cors);
      }
    }

    return jsonResponse({ error: 'NOT_FOUND' }, 404, cors);
  },
};
