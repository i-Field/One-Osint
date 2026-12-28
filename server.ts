import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT) || 3000;
const MAX_PROXY_BYTES = 2 * 1024 * 1024; // 2 MB hard cap
const MAX_WMN_SITE_BYTES = 256 * 1024; // 256 KB per username profile check
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 15_000;
const MIN_TIMEOUT_MS = 2_000;

const ALLOWLIST_HOSTS = new Set<string>([
  'rdap.org',
  'dns.google',
  'crt.sh',
  'web.archive.org',
  'internetdb.shodan.io',
  'raw.githubusercontent.com',
]);

const WMN_URL =
  'https://raw.githubusercontent.com/WebBreacher/WhatsMyName/main/wmn-data.json';

interface WmnSite {
  name: string;
  uri_check: string;
  uri_pretty?: string;
  e_code: number;
  e_string: string;
  m_string: string;
  m_code: number;
  cat: string;
  valid?: boolean;
  headers?: Record<string, string>;
  post_body?: string;
}

interface WmnCache {
  fetchedAt: number;
  sites: WmnSite[];
  categories: Record<string, number>;
}

let wmnCache: WmnCache | null = null;
const WMN_CACHE_TTL_MS = 60 * 60 * 1000;

function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && parts[2] === 100) return true;
    if (a === 203 && b === 0 && parts[2] === 113) return true;
    if (a >= 224) return true; // multicast & reserved
    return false;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // link-local
    }
    if (lower.startsWith('ff')) return true; // multicast
    // IPv4-mapped IPv6 address (::ffff:127.0.0.1)
    const v4Match = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4Match) return isPrivateOrReservedIp(v4Match[1]);
    return false;
  }
  return true;
}

function isHostnameLiteralForbidden(hostname: string): boolean {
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
  if (net.isIP(lower)) {
    return isPrivateOrReservedIp(lower);
  }
  return false;
}

async function assertSafeResolvedHost(hostname: string): Promise<void> {
  if (isHostnameLiteralForbidden(hostname)) {
    throw new Error('FORBIDDEN_HOST');
  }
  const cleanHost = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost)) return;
  try {
    const records = await dns.lookup(cleanHost, { all: true, verbatim: true });
    if (!records.length) throw new Error('DNS_EMPTY');
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('FORBIDDEN_IP');
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'FORBIDDEN_IP' || msg === 'FORBIDDEN_HOST') throw err;
    throw new Error('DNS_RESOLUTION_FAILED');
  }
}

function isAllowedRdapRedirectHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (isHostnameLiteralForbidden(lower)) return false;
  return (
    ALLOWLIST_HOSTS.has(lower) ||
    lower.startsWith('rdap.') ||
    lower.includes('.rdap.') ||
    lower === 'whois.arin.net' ||
    lower === 'apps.db.ripe.net'
  );
}

async function readBodyWithLimit(
  response: globalThis.Response,
  maxBytes: number
): Promise<{ text: string; truncated: boolean; byteLength: number }> {
  const contentLength = response.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new Error('RESPONSE_TOO_LARGE');
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    const len = Buffer.byteLength(text, 'utf8');
    if (len > maxBytes) throw new Error('RESPONSE_TOO_LARGE');
    return { text, truncated: false, byteLength: len };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }

  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return {
    text: merged.toString('utf8'),
    truncated,
    byteLength: merged.byteLength,
  };
}

function clampTimeout(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, Math.round(n)));
}

function validateSafeUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('INVALID_URL');
  }
  if (parsed.protocol !== 'https:') throw new Error('HTTPS_ONLY');
  if (parsed.username || parsed.password) throw new Error('CREDENTIALS_FORBIDDEN');
  if (parsed.port && parsed.port !== '443') throw new Error('PORT_FORBIDDEN');
  return parsed;
}

async function fetchWithSafeRedirects(
  initialUrl: string,
  timeoutMs: number,
  maxBytes: number,
  allowHostCheck: (hostname: string) => boolean,
  headers: Record<string, string> = {},
  maxHops = 3
): Promise<{ status: number; contentType: string; text: string; finalUrl: string; truncated: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = initialUrl;
    for (let hop = 0; hop <= maxHops; hop++) {
      const parsed = validateSafeUrl(currentUrl);
      if (!allowHostCheck(parsed.hostname.toLowerCase())) {
        throw new Error('HOST_NOT_ALLOWED');
      }
      await assertSafeResolvedHost(parsed.hostname);

      const resp = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'OneOSINTDashboard/1.0 (Personal Public-Data Lookup)',
          Accept: 'application/json, text/plain;q=0.9, text/html;q=0.8, */*;q=0.5',
          ...headers,
        },
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location || hop === maxHops) {
          return {
            status: resp.status,
            contentType: resp.headers.get('content-type') || 'text/plain',
            text: '',
            finalUrl: currentUrl,
            truncated: false,
          };
        }
        currentUrl = new URL(location, parsed).toString();
        continue;
      }

      const body = await readBodyWithLimit(resp, maxBytes);
      return {
        status: resp.status,
        contentType: resp.headers.get('content-type') || 'text/plain',
        text: body.text,
        finalUrl: currentUrl,
        truncated: body.truncated,
      };
    }
    throw new Error('TOO_MANY_REDIRECTS');
  } finally {
    clearTimeout(timer);
  }
}

async function loadWmnDatabase(): Promise<WmnCache> {
  if (wmnCache && Date.now() - wmnCache.fetchedAt < WMN_CACHE_TTL_MS) {
    return wmnCache;
  }
  const result = await fetchWithSafeRedirects(
    WMN_URL,
    12_000,
    MAX_PROXY_BYTES,
    (host) => host === 'raw.githubusercontent.com'
  );
  if (result.status !== 200) {
    throw new Error(`WMN_FETCH_${result.status}`);
  }
  const parsed = JSON.parse(result.text) as { sites?: WmnSite[] };
  const sites = Array.isArray(parsed.sites)
    ? parsed.sites.filter(
        (s) =>
          s &&
          s.valid !== false &&
          !s.post_body &&
          typeof s.uri_check === 'string' &&
          s.uri_check.startsWith('https://') &&
          s.uri_check.includes('{account}')
      )
    : [];

  const categories: Record<string, number> = {};
  for (const s of sites) {
    const cat = (s.cat || 'misc').toLowerCase();
    categories[cat] = (categories[cat] || 0) + 1;
  }

  wmnCache = {
    fetchedAt: Date.now(),
    sites,
    categories,
  };
  return wmnCache;
}

function mapProxyError(err: unknown): { status: number; code: string; message: string } {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : 'UNKNOWN';

  if (name === 'AbortError') {
    return { status: 504, code: 'TIMEOUT', message: 'Upstream request timed out.' };
  }
  switch (msg) {
    case 'INVALID_URL':
      return { status: 400, code: 'INVALID_URL', message: 'Invalid URL provided.' };
    case 'HTTPS_ONLY':
    case 'PORT_FORBIDDEN':
    case 'CREDENTIALS_FORBIDDEN':
      return { status: 400, code: 'UNSAFE_URL', message: 'Only standard HTTPS URLs are permitted.' };
    case 'HOST_NOT_ALLOWED':
      return { status: 403, code: 'HOST_NOT_ALLOWED', message: 'Target host is not in the proxy allowlist.' };
    case 'FORBIDDEN_HOST':
    case 'FORBIDDEN_IP':
      return { status: 403, code: 'FORBIDDEN_IP', message: 'Private or loopback addresses are blocked.' };
    case 'RESPONSE_TOO_LARGE':
      return { status: 413, code: 'RESPONSE_TOO_LARGE', message: 'Response exceeded the 2 MB safety limit.' };
    case 'DNS_RESOLUTION_FAILED':
    case 'DNS_EMPTY':
      return { status: 502, code: 'UPSTREAM_UNAVAILABLE', message: 'Upstream host could not be resolved.' };
    default:
      return { status: 502, code: 'UPSTREAM_UNAVAILABLE', message: 'Upstream source is currently unavailable.' };
  }
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );
  return results;
}

function setProxyCors(req: Request, res: Response) {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host === String(host)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
    } catch {
      // ignore invalid origin
    }
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-hibp-key');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/sw.js', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  app.use('/api', (req, res, next) => {
    setProxyCors(req, res);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'one-osint-proxy' });
  });

  // Strict GET-only allowlist proxy mirroring Cloudflare worker.js
  app.get('/api/proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'MISSING_URL', message: 'Query parameter url is required.' });
      return;
    }

    let initialHost = '';
    try {
      const parsed = validateSafeUrl(rawUrl);
      initialHost = parsed.hostname.toLowerCase();
      if (!ALLOWLIST_HOSTS.has(initialHost)) {
        res.status(403).json({
          error: 'HOST_NOT_ALLOWED',
          message: 'Target host is not in the proxy allowlist.',
        });
        return;
      }
    } catch (err) {
      const mapped = mapProxyError(err);
      res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
      return;
    }

    const timeoutMs = clampTimeout(req.query.timeout);
    const allowHost =
      initialHost === 'rdap.org'
        ? isAllowedRdapRedirectHost
        : (host: string) => host === initialHost;

    try {
      const result = await fetchWithSafeRedirects(
        rawUrl,
        timeoutMs,
        MAX_PROXY_BYTES,
        allowHost,
        {},
        initialHost === 'rdap.org' ? 3 : 2
      );
      res.status(result.status);
      res.setHeader('Content-Type', result.contentType.includes('json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(result.text);
    } catch (err) {
      const mapped = mapProxyError(err);
      res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
    }
  });

  // WhatsMyName metadata (cached list of categories & total count)
  app.get('/api/wmn/meta', async (_req, res) => {
    try {
      const cache = await loadWmnDatabase();
      res.json({
        totalSites: cache.sites.length,
        categories: cache.categories,
        fetchedAt: cache.fetchedAt,
        source: WMN_URL,
      });
    } catch (err) {
      const mapped = mapProxyError(err);
      res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
    }
  });

  // Real WhatsMyName username checker (batched, safe HTTPS-only, IP-checked)
  app.get('/api/username-check', async (req, res) => {
    const username = typeof req.query.username === 'string' ? req.query.username.trim() : '';
    if (!/^[a-zA-Z0-9._-]{2,64}$/.test(username)) {
      res.status(400).json({
        error: 'INVALID_USERNAME',
        message: 'Username must be 2–64 characters (letters, digits, ., _, -).',
      });
      return;
    }

    const category =
      typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'priority';
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0);
    const limit = Math.min(30, Math.max(1, Number.parseInt(String(req.query.limit ?? '24'), 10) || 24));
    const timeoutMs = Math.min(6_000, Math.max(2_000, clampTimeout(req.query.timeout ?? 4500)));

    try {
      const cache = await loadWmnDatabase();

      const PRIORITY_NAMES = new Set([
        'GitHub',
        'GitLab',
        'Reddit',
        'X (Twitter)',
        'Twitter',
        'Telegram',
        'YouTube',
        'Twitch',
        'HackerNews',
        'Dev.to',
        'Keybase',
        'Medium',
        'Steam Community (User)',
        'Steam',
        'DockerHub',
        'npm',
        'PyPI',
        'StackOverflow',
        'Mastodon',
        'Codepen',
        'Bitbucket',
        'Gravatar',
        'SoundCloud',
        'Vimeo',
        'Behance',
        'Dribbble',
        'Spotify',
        'Flickr',
        'Pinterest',
        'TikTok',
        'Instagram',
        'Patreon',
        'BuyMeACoffee',
        'Substack',
        'ProductHunt',
        'Replit',
        'HuggingFace',
        'Kaggle',
        'LeetCode',
        'Bluesky',
        'Threads',
        'VK',
        'Habr',
      ]);

      let filtered: WmnSite[];
      if (category === 'all') {
        filtered = cache.sites;
      } else if (category === 'priority') {
        const picked = cache.sites.filter((s) => PRIORITY_NAMES.has(s.name));
        filtered = picked.length >= 20 ? picked : cache.sites.slice(0, 60);
      } else {
        filtered = cache.sites.filter((s) => (s.cat || '').toLowerCase() === category);
      }

      const batch = filtered.slice(offset, offset + limit);
      const encodedUser = encodeURIComponent(username);

      const results = await runPool(batch, 6, async (site) => {
        const started = Date.now();
        const checkUrl = site.uri_check.replaceAll('{account}', encodedUser);
        const prettyUrl = (site.uri_pretty || site.uri_check).replaceAll('{account}', encodedUser);

        try {
          const resp = await fetchWithSafeRedirects(
            checkUrl,
            timeoutMs,
            MAX_WMN_SITE_BYTES,
            (host) => !isHostnameLiteralForbidden(host),
            site.headers || {},
            2
          );
          const elapsedMs = Date.now() - started;

          const body = resp.text;
          const eMatch =
            resp.status === site.e_code &&
            (!site.e_string || body.includes(site.e_string));
          const mMatch =
            Boolean(site.m_string) && body.includes(site.m_string);

          let status: 'found' | 'not_found' | 'blocked' | 'unknown';
          if (resp.status === 429 || resp.status === 403 || resp.status === 503) {
            status = 'blocked';
          } else if (eMatch && !mMatch) {
            status = 'found';
          } else if (resp.status === site.m_code || mMatch) {
            status = 'not_found';
          } else if (resp.status === 404 || resp.status === 410) {
            status = 'not_found';
          } else {
            status = 'unknown';
          }

          return {
            name: site.name,
            category: site.cat || 'misc',
            url: prettyUrl,
            checkUrl,
            status,
            httpStatus: resp.status,
            elapsedMs,
          };
        } catch {
          return {
            name: site.name,
            category: site.cat || 'misc',
            url: prettyUrl,
            checkUrl,
            status: 'blocked' as const,
            httpStatus: 0,
            elapsedMs: Date.now() - started,
          };
        }
      });

      res.json({
        username,
        category,
        offset,
        limit,
        totalInCategory: filtered.length,
        hasMore: offset + batch.length < filtered.length,
        results,
      });
    } catch (err) {
      const mapped = mapProxyError(err);
      res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
    }
  });

  // Optional HaveIBeenPwned check (strictly requires user-supplied key in header; never logged or stored)
  app.get('/api/hibp', async (req, res) => {
    const apiKey = req.headers['x-hibp-key'];
    const email = typeof req.query.email === 'string' ? req.query.email.trim() : '';

    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      res.status(400).json({ error: 'NO_KEY', message: 'HaveIBeenPwned API key is required.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      res.status(400).json({ error: 'INVALID_EMAIL', message: 'Valid email address is required.' });
      return;
    }

    const hibpUrl = `https://haveibeenpwned.com/api/v3/breachedaccount/${encodeURIComponent(email)}?truncateResponse=false`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), clampTimeout(req.query.timeout));
      try {
        const resp = await fetch(hibpUrl, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'hibp-api-key': apiKey.trim(),
            'user-agent': 'OneOSINTDashboard/1.0',
            Accept: 'application/json',
          },
        });
        if (resp.status === 404) {
          res.json({ status: 'clean', breaches: [] });
          return;
        }
        if (resp.status === 401 || resp.status === 403) {
          res.status(resp.status).json({ error: 'INVALID_KEY', message: 'HIBP API key rejected.' });
          return;
        }
        if (resp.status === 429) {
          res.status(429).json({ error: 'RATE_LIMIT', message: 'HIBP rate limit reached.' });
          return;
        }
        if (!resp.ok) {
          res.status(502).json({ error: 'UPSTREAM_UNAVAILABLE', message: `HIBP returned HTTP ${resp.status}.` });
          return;
        }
        const body = await readBodyWithLimit(resp, MAX_PROXY_BYTES);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(JSON.stringify({ status: 'breached', breaches: JSON.parse(body.text) }));
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      const mapped = mapProxyError(err);
      res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
    }
  });

  // Serve built dist/ bundle with gzip whenever available for fast, deterministic
  // mobile/iframe loads (falls back to Vite middleware if dist/ is not built yet).
  const distPath = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distPath, 'index.html');
  const hasDist = fs.existsSync(distIndex);

  if (hasDist) {
    const MIME: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.webmanifest': 'application/manifest+json; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.ico': 'image/x-icon',
      '.woff2': 'font/woff2',
      '.md': 'text/markdown; charset=utf-8',
    };
    const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.md']);

    const sendFileOptimized = (req: Request, res: Response, filePath: string, next: () => void) => {
      let raw: Buffer;
      try {
        raw = fs.readFileSync(filePath);
      } catch {
        next();
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const baseName = path.basename(filePath);
      const mime = MIME[ext] || 'application/octet-stream';
      res.setHeader('Content-Type', mime);

      if (baseName === 'sw.js' || baseName === 'index.html') {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        res.setHeader('Pragma', 'no-cache');
      } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }

      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (COMPRESSIBLE.has(ext) && raw.byteLength > 1024 && acceptEncoding.includes('gzip')) {
        const gzipped = zlib.gzipSync(raw);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(gzipped.byteLength));
        res.end(req.method === 'HEAD' ? undefined : gzipped);
        return;
      }
      res.setHeader('Content-Length', String(raw.byteLength));
      res.end(req.method === 'HEAD' ? undefined : raw);
    };

    app.use((req, res, next) => {
      if (req.path.startsWith('/api/') || (req.method !== 'GET' && req.method !== 'HEAD')) {
        next();
        return;
      }
      let safeRel = '';
      try {
        safeRel = decodeURIComponent(req.path).replace(/^\/+/, '');
      } catch {
        res.status(400).end('Bad request');
        return;
      }
      const candidate = safeRel ? path.resolve(distPath, safeRel) : distIndex;
      if (
        (candidate === distIndex || candidate.startsWith(distPath + path.sep)) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      ) {
        sendFileOptimized(req, res, candidate, next);
        return;
      }
      if (!path.extname(safeRel)) {
        sendFileOptimized(req, res, distIndex, next);
        return;
      }
      next();
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`One OSINT Dashboard listening on http://localhost:${PORT} (mode: ${hasDist ? 'dist' : 'vite-dev'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
