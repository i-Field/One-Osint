import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { DISPOSABLE_DOMAINS, PRIVACY_RELAY_DOMAINS } from './disposable';
import { getSource } from './sources';
import type {
  AppSettings,
  KeyValueRow,
  Language,
  PivotAction,
  QueryType,
  ResultCardData,
  ResultStatus,
  UsernameHit,
} from '../types/osint';

export function detectQueryType(raw: string): QueryType | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^https?:\/\/.+\.(png|jpe?g|webp|gif|bmp|avif)(\?.*)?$/i.test(v)) {
    return 'image';
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'email';
  if (/^\d{15}$/.test(v.replace(/[\s-]/g, ''))) return 'imei';
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(v)) return 'ip';
  if (/^[0-9a-fA-F:]{3,39}$/.test(v) && v.includes(':')) return 'ip';
  if (/^\+[\d\s().-]{7,20}$/.test(v)) return 'phone';
  const cleanedHost = v.replace(/^https?:\/\//i, '').split('/')[0].split('?')[0].toLowerCase();
  if (
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(cleanedHost) &&
    !v.includes(' ')
  ) {
    return 'domain';
  }
  if (/^[a-zA-Z0-9._-]{2,64}$/.test(v)) return 'username';
  return null;
}

export function normalizeTarget(type: QueryType, raw: string): string {
  const trimmed = raw.trim();
  if (type === 'domain') {
    return trimmed
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0]
      .split('?')[0]
      .split('#')[0]
      .split(':')[0]
      .toLowerCase();
  }
  if (type === 'email') return trimmed.toLowerCase();
  if (type === 'imei') return trimmed.replace(/[\s-]/g, '');
  if (type === 'ip') return trimmed.replace(/^https?:\/\//i, '').split('/')[0].trim();
  return trimmed;
}

function getProxyBase(settings: AppSettings): string {
  return settings.proxyBaseUrl.trim().replace(/\/+$/, '');
}

async function fetchViaProxy(
  targetUrl: string,
  settings: AppSettings,
  signal?: AbortSignal
): Promise<{ ok: boolean; status: number; text: string; elapsedMs: number; errorStatus?: ResultStatus; errorMessage?: string }> {
  const base = getProxyBase(settings);
  const timeoutMs = Math.max(3, Math.min(15, settings.timeoutSec)) * 1000;
  const proxyUrl = `${base}/api/proxy?url=${encodeURIComponent(targetUrl)}&timeout=${timeoutMs}`;
  const started = performance.now();

  try {
    const resp = await fetch(proxyUrl, {
      method: 'GET',
      signal,
      headers: { Accept: 'application/json, text/plain;q=0.9, */*;q=0.5' },
    });
    const text = await resp.text();
    const elapsedMs = Math.round(performance.now() - started);

    if (resp.status === 429) {
      return { ok: false, status: 429, text, elapsedMs, errorStatus: 'rate_limit', errorMessage: 'HTTP 429' };
    }
    if (resp.status === 504) {
      return { ok: false, status: 504, text, elapsedMs, errorStatus: 'timeout', errorMessage: 'HTTP 504' };
    }
    if (resp.status === 403 && text.includes('HOST_NOT_ALLOWED')) {
      return { ok: false, status: 403, text, elapsedMs, errorStatus: 'cors', errorMessage: 'Allowlist blocked' };
    }
    if (!resp.ok) {
      return { ok: false, status: resp.status, text, elapsedMs, errorStatus: resp.status === 404 ? 'empty' : 'error', errorMessage: `HTTP ${resp.status}` };
    }
    return { ok: true, status: resp.status, text, elapsedMs };
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - started);
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, status: 0, text: '', elapsedMs, errorStatus: 'timeout', errorMessage: 'Aborted / timeout' };
    }
    return { ok: false, status: 0, text: '', elapsedMs, errorStatus: 'cors', errorMessage: 'Proxy unreachable or CORS blocked' };
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeCardId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// ---------------------------------------------------------------------------
// 1. DNS over HTTPS helper
// ---------------------------------------------------------------------------
interface DohAnswer {
  name: string;
  type: number;
  TTL: number;
  data: string;
}
interface DohResponse {
  Status: number;
  Answer?: DohAnswer[];
}

async function queryDoh(
  name: string,
  rrType: string,
  settings: AppSettings,
  signal?: AbortSignal
): Promise<DohResponse | null> {
  const url = `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${encodeURIComponent(rrType)}`;
  const res = await fetchViaProxy(url, settings, signal);
  if (!res.ok) return null;
  try {
    return JSON.parse(res.text) as DohResponse;
  } catch {
    return null;
  }
}

function detectInfraHints(records: {
  a: string[];
  ns: string[];
  mx: string[];
  txt: string[];
  cname: string[];
}): string[] {
  const blob = [...records.ns, ...records.mx, ...records.txt, ...records.cname]
    .join(' ')
    .toLowerCase();
  const hints: string[] = [];
  if (blob.includes('cloudflare')) hints.push('Cloudflare');
  if (blob.includes('cloudfront') || blob.includes('amazonaws')) hints.push('AWS');
  if (blob.includes('fastly')) hints.push('Fastly');
  if (blob.includes('vercel')) hints.push('Vercel');
  if (blob.includes('netlify')) hints.push('Netlify');
  if (blob.includes('github.io') || blob.includes('github-pages')) hints.push('GitHub Pages');
  if (blob.includes('google-site-verification') || blob.includes('aspmx.l.google') || blob.includes('smtp.google.com')) {
    hints.push('Google Workspace');
  }
  if (blob.includes('outlook.com') || blob.includes('protection.outlook') || blob.includes('ms=')) {
    hints.push('Microsoft 365');
  }
  if (blob.includes('protonmail') || blob.includes('proton.ch')) hints.push('Proton Mail');
  if (blob.includes('yandex')) hints.push('Yandex Mail / DNS');
  if (blob.includes('mail.ru')) hints.push('Mail.ru');
  if (blob.includes('zoho')) hints.push('Zoho');
  if (blob.includes('sendgrid')) hints.push('SendGrid');
  if (blob.includes('mailgun')) hints.push('Mailgun');
  if (blob.includes('v=spf1')) hints.push('SPF');
  return [...new Set(hints)];
}

// ---------------------------------------------------------------------------
// 2. RDAP Module (Domain & IP)
// ---------------------------------------------------------------------------
export async function checkRdap(
  target: string,
  settings: AppSettings,
  lang: Language,
  signal?: AbortSignal
): Promise<ResultCardData> {
  const src = getSource('rdap');
  const url = src.buildEndpoint!(target);
  const originalUrl = src.buildOriginalUrl(target);
  const res = await fetchViaProxy(url, settings, signal);

  if (!res.ok) {
    return {
      id: makeCardId('rdap'),
      sourceId: 'rdap',
      sourceName: src.name,
      status: res.errorStatus || 'error',
      summary:
        res.errorStatus === 'empty'
          ? lang === 'ru'
            ? 'Запись RDAP не найдена в публичном реестре.'
            : 'No RDAP record found in the public registry.'
          : lang === 'ru'
            ? `Ошибка запроса RDAP (${res.errorMessage || 'недоступен'}).`
            : `RDAP lookup failed (${res.errorMessage || 'unavailable'}).`,
      elapsedMs: res.elapsedMs,
      originalUrl,
      checkedAt: nowIso(),
    };
  }

  try {
    const data = JSON.parse(res.text) as Record<string, unknown>;
    const rows: KeyValueRow[] = [];

    if (typeof data.ldhName === 'string') rows.push({ label: 'Domain', value: data.ldhName, mono: true });
    if (typeof data.handle === 'string') rows.push({ label: 'Handle', value: data.handle, mono: true });
    if (typeof data.name === 'string') rows.push({ label: 'Network', value: data.name });
    if (typeof data.country === 'string') rows.push({ label: 'Country', value: data.country });
    if (typeof data.startAddress === 'string' && typeof data.endAddress === 'string') {
      rows.push({ label: 'Range', value: `${data.startAddress} – ${data.endAddress}`, mono: true });
    }

    const events = Array.isArray(data.events) ? (data.events as Array<{ eventAction?: string; eventDate?: string }>) : [];
    for (const ev of events) {
      if (ev.eventAction && ev.eventDate) {
        if (['registration', 'expiration', 'last changed'].includes(ev.eventAction)) {
          rows.push({
            label: ev.eventAction[0].toUpperCase() + ev.eventAction.slice(1),
            value: ev.eventDate.slice(0, 10),
            mono: true,
          });
        }
      }
    }

    const entities = Array.isArray(data.entities)
      ? (data.entities as Array<{ roles?: string[]; vcardArray?: unknown[] }>)
      : [];
    for (const ent of entities) {
      if (Array.isArray(ent.roles) && (ent.roles.includes('registrar') || ent.roles.includes('registrant'))) {
        const vcard = Array.isArray(ent.vcardArray) && Array.isArray(ent.vcardArray[1])
          ? (ent.vcardArray[1] as Array<unknown[]>)
          : [];
        const fn = vcard.find((item) => Array.isArray(item) && item[0] === 'fn');
        if (fn && typeof fn[3] === 'string') {
          rows.push({
            label: ent.roles[0][0].toUpperCase() + ent.roles[0].slice(1),
            value: fn[3],
          });
        }
      }
    }

    const nsList = Array.isArray(data.nameservers)
      ? (data.nameservers as Array<{ ldhName?: string }>).map((n) => n.ldhName).filter(Boolean) as string[]
      : [];
    if (nsList.length > 0) {
      rows.push({ label: 'Nameservers', value: nsList.slice(0, 6).join(', '), mono: true });
    }

    const statusList = Array.isArray(data.status) ? (data.status as string[]) : [];
    if (statusList.length > 0) {
      rows.push({ label: 'Status', value: statusList.slice(0, 4).join(', ') });
    }

    const registrarRow = rows.find((r) => r.label === 'Registrar' || r.label === 'Network');
    const summary = registrarRow
      ? lang === 'ru'
        ? `${registrarRow.label}: ${registrarRow.value} · полей: ${rows.length}`
        : `${registrarRow.label}: ${registrarRow.value} · ${rows.length} fields`
      : lang === 'ru'
        ? `Получено полей RDAP: ${rows.length}`
        : `Retrieved ${rows.length} RDAP fields`;

    return {
      id: makeCardId('rdap'),
      sourceId: 'rdap',
      sourceName: src.name,
      status: 'ok',
      summary,
      elapsedMs: res.elapsedMs,
      originalUrl,
      rows,
      raw: data,
      checkedAt: nowIso(),
    };
  } catch {
    return {
      id: makeCardId('rdap'),
      sourceId: 'rdap',
      sourceName: src.name,
      status: 'error',
      summary: lang === 'ru' ? 'Не удалось разобрать ответ RDAP.' : 'Failed to parse RDAP response.',
      elapsedMs: res.elapsedMs,
      originalUrl,
      checkedAt: nowIso(),
    };
  }
}

// ---------------------------------------------------------------------------
// 3. DNS over HTTPS Module (Multi-record + DMARC + CAA + Infra detection)
// ---------------------------------------------------------------------------
export async function checkDns(
  domain: string,
  settings: AppSettings,
  lang: Language,
  signal?: AbortSignal
): Promise<{ card: ResultCardData; ipv4s: string[] }> {
  const src = getSource('dns');
  const started = performance.now();
  const [aRes, aaaaRes, mxRes, nsRes, txtRes, cnameRes, caaRes, dmarcRes, soaRes] = await Promise.all([
    queryDoh(domain, 'A', settings, signal),
    queryDoh(domain, 'AAAA', settings, signal),
    queryDoh(domain, 'MX', settings, signal),
    queryDoh(domain, 'NS', settings, signal),
    queryDoh(domain, 'TXT', settings, signal),
    queryDoh(domain, 'CNAME', settings, signal),
    queryDoh(domain, 'CAA', settings, signal),
    queryDoh(`_dmarc.${domain}`, 'TXT', settings, signal),
    queryDoh(domain, 'SOA', settings, signal),
  ]);
  const elapsedMs = Math.round(performance.now() - started);

  const pick = (r: DohResponse | null, typeNum: number): string[] =>
    (r?.Answer || []).filter((ans) => ans.type === typeNum).map((ans) => ans.data.replace(/\.$/, ''));

  const ipv4s = pick(aRes, 1);
  const ipv6s = pick(aaaaRes, 28);
  const mx = pick(mxRes, 15);
  const ns = pick(nsRes, 2);
  const txt = pick(txtRes, 16).map((t) => t.replace(/^"|"$/g, ''));
  const cname = pick(cnameRes, 5);
  const caa = pick(caaRes, 257);
  const dmarc = pick(dmarcRes, 16).map((t) => t.replace(/^"|"$/g, ''));
  const soa = pick(soaRes, 6);

  const rows: KeyValueRow[] = [];
  for (const ip of ipv4s) {
    rows.push({
      label: 'A',
      value: ip,
      mono: true,
      pivot: { label: 'Shodan', type: 'ip', value: ip },
    });
  }
  for (const ip6 of ipv6s.slice(0, 4)) rows.push({ label: 'AAAA', value: ip6, mono: true });
  for (const r of cname.slice(0, 3)) rows.push({ label: 'CNAME', value: r, mono: true });
  for (const r of mx.slice(0, 6)) rows.push({ label: 'MX', value: r, mono: true });
  for (const r of ns.slice(0, 6)) rows.push({ label: 'NS', value: r, mono: true });
  for (const r of dmarc.slice(0, 2)) rows.push({ label: 'DMARC', value: r, mono: true });
  for (const r of caa.slice(0, 4)) rows.push({ label: 'CAA', value: r, mono: true });
  for (const r of soa.slice(0, 1)) rows.push({ label: 'SOA', value: r, mono: true });
  for (const r of txt.slice(0, 8)) rows.push({ label: 'TXT', value: r, mono: true });

  const infra = detectInfraHints({ a: ipv4s, ns, mx, txt, cname });
  if (dmarc.length > 0) infra.push('DMARC');

  const status: ResultStatus =
    rows.length > 0 ? 'ok' : aRes === null ? 'error' : 'empty';

  const summary =
    status === 'ok'
      ? lang === 'ru'
        ? `Найдено записей: ${rows.length} (A: ${ipv4s.length}, MX: ${mx.length}, NS: ${ns.length})${infra.length ? ` · ${infra.join(', ')}` : ''}`
        : `${rows.length} records (A: ${ipv4s.length}, MX: ${mx.length}, NS: ${ns.length})${infra.length ? ` · ${infra.join(', ')}` : ''}`
      : status === 'empty'
        ? lang === 'ru'
          ? 'DNS-записи не обнаружены.'
          : 'No DNS records found.'
        : lang === 'ru'
          ? 'DNS over HTTPS сейчас недоступен.'
          : 'DNS over HTTPS is currently unavailable.';

  const pivots: PivotAction[] = ipv4s.map((ip) => ({
    label: ip,
    type: 'ip',
    value: ip,
  }));

  return {
    card: {
      id: makeCardId('dns'),
      sourceId: 'dns',
      sourceName: src.name,
      status,
      summary,
      elapsedMs,
      originalUrl: src.buildOriginalUrl(domain),
      rows,
      tags: infra,
      pivots,
      links: [
        { label: 'security.txt', url: `https://${domain}/.well-known/security.txt` },
        { label: 'robots.txt', url: `https://${domain}/robots.txt` },
      ],
      raw: { A: ipv4s, AAAA: ipv6s, MX: mx, NS: ns, TXT: txt, DMARC: dmarc, CAA: caa, SOA: soa },
      checkedAt: nowIso(),
    },
    ipv4s,
  };
}

// ---------------------------------------------------------------------------
// 4. crt.sh Certificate Transparency Module
// ---------------------------------------------------------------------------
interface CrtEntry {
  common_name?: string;
  name_value?: string;
  issuer_name?: string;
  not_before?: string;
  not_after?: string;
}

export async function checkCrtSh(
  domain: string,
  settings: AppSettings,
  lang: Language,
  signal?: AbortSignal
): Promise<ResultCardData> {
  const src = getSource('crtsh');
  const url = src.buildEndpoint!(domain);
  const originalUrl = src.buildOriginalUrl(domain);
  const res = await fetchViaProxy(url, settings, signal);

  if (!res.ok) {
    return {
      id: makeCardId('crtsh'),
      sourceId: 'crtsh',
      sourceName: src.name,
      status: res.errorStatus || 'error',
      summary:
        res.errorStatus === 'timeout'
          ? lang === 'ru'
            ? 'crt.sh не ответил вовремя (высокая нагрузка). Откройте оригинал или увеличьте таймаут.'
            : 'crt.sh timed out under load. Open original link or increase timeout.'
          : lang === 'ru'
            ? `crt.sh недоступен (${res.errorMessage || 'ошибка'}).`
            : `crt.sh unavailable (${res.errorMessage || 'error'}).`,
      elapsedMs: res.elapsedMs,
      originalUrl,
      checkedAt: nowIso(),
    };
  }

  try {
    const entries = JSON.parse(res.text) as CrtEntry[];
    if (!Array.isArray(entries) || entries.length === 0) {
      return {
        id: makeCardId('crtsh'),
        sourceId: 'crtsh',
        sourceName: src.name,
        status: 'empty',
        summary: lang === 'ru' ? 'Сертификаты не найдены.' : 'No certificates found.',
        elapsedMs: res.elapsedMs,
        originalUrl,
        checkedAt: nowIso(),
      };
    }

    const subSet = new Set<string>();
    const issuerSet = new Set<string>();
    let earliest = '';
    let latest = '';

    for (const item of entries) {
      if (item.name_value) {
        for (const line of item.name_value.split('\n')) {
          const clean = line.trim().toLowerCase().replace(/^\*\./, '');
          if (clean && clean.endsWith(domain) && !clean.includes(' ')) {
            subSet.add(clean);
          }
        }
      }
      if (item.issuer_name) {
        const cnMatch = item.issuer_name.match(/O=([^,]+)/i) || item.issuer_name.match(/CN=([^,]+)/i);
        if (cnMatch) issuerSet.add(cnMatch[1].trim());
      }
      if (item.not_before && (!earliest || item.not_before < earliest)) earliest = item.not_before;
      if (item.not_after && (!latest || item.not_after > latest)) latest = item.not_after;
    }

    const subdomains = [...subSet].sort();
    const issuers = [...issuerSet].slice(0, 6);
    const rows: KeyValueRow[] = [
      { label: lang === 'ru' ? 'Всего сертификатов' : 'Certificates logged', value: String(entries.length), mono: true },
      { label: lang === 'ru' ? 'Уникальных субдоменов' : 'Unique subdomains', value: String(subdomains.length), mono: true },
    ];
    if (earliest) rows.push({ label: lang === 'ru' ? 'Первый сертификат' : 'Earliest cert', value: earliest.slice(0, 10), mono: true });
    if (latest) rows.push({ label: lang === 'ru' ? 'Последний срок' : 'Latest expiry', value: latest.slice(0, 10), mono: true });
    if (issuers.length > 0) rows.push({ label: lang === 'ru' ? 'Издатели (CA)' : 'Issuers (CA)', value: issuers.join(', ') });

    const pivots: PivotAction[] = subdomains.slice(0, 40).map((sub) => ({
      label: sub,
      type: 'domain',
      value: sub,
    }));

    return {
      id: makeCardId('crtsh'),
      sourceId: 'crtsh',
      sourceName: src.name,
      status: 'found',
      summary:
        lang === 'ru'
          ? `Найдено ${subdomains.length} субдоменов по ${entries.length} SSL-сертификатам.`
          : `Discovered ${subdomains.length} subdomains across ${entries.length} SSL certificates.`,
      elapsedMs: res.elapsedMs,
      originalUrl,
      rows,
      pivots,
      raw: entries.slice(0, 40),
      checkedAt: nowIso(),
    };
  } catch {
    return {
      id: makeCardId('crtsh'),
      sourceId: 'crtsh',
      sourceName: src.name,
      status: 'error',
      summary: lang === 'ru' ? 'Ответ crt.sh не является корректным JSON.' : 'crt.sh did not return valid JSON.',
      elapsedMs: res.elapsedMs,
      originalUrl,
      checkedAt: nowIso(),
    };
  }
}

// ---------------------------------------------------------------------------
// 5. Wayback CDX Module
// ---------------------------------------------------------------------------
export async function checkWayback(
  target: string,
  settings: AppSettings,
  lang: Language,
  signal?: AbortSignal
): Promise<ResultCardData> {
  const src = getSource('wayback');
  const url = src.buildEndpoint!(target);
  const originalUrl = src.buildOriginalUrl(target);
  const res = await fetchViaProxy(url, settings, signal);

  if (!res.ok) {
    return {
      id: makeCardId('wayback'),
      sourceId: 'wayback',
      sourceName: src.name,
      status: res.errorStatus || 'error',
      summary:
        lang === 'ru'
          ? `Wayback CDX недоступен (${res.errorMessage || 'ошибка'}).`
          : `Wayback CDX unavailable (${res.errorMessage || 'error'}).`,
      elapsedMs: res.elapsedMs,
      originalUrl,
      checkedAt: nowIso(),
    };
  }

  try {
    const data = JSON.parse(res.text) as string[][];
    if (!Array.isArray(data) || data.length <= 1) {
      return {
        id: makeCardId('wayback'),
        sourceId: 'wayback',
        sourceName: src.name,
        status: 'empty',
        summary: lang === 'ru' ? 'Архивные снимки не найдены.' : 'No archived snapshots found.',
        elapsedMs: res.elapsedMs,
        originalUrl,
        checkedAt: nowIso(),
      };
    }

    const snapshots = data.slice(1);
    const rows: KeyValueRow[] = snapshots.slice(0, 12).map((row) => {
      const [ts, orig, code, mime] = row;
      const dateStr = ts && ts.length >= 8 ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}` : ts || '—';
      const archiveLink = ts && orig ? `https://web.archive.org/web/${ts}/${orig}` : originalUrl;
      return {
        label: `${dateStr} · ${code || '—'}`,
        value: `${orig || target}${mime ? ` (${mime})` : ''}`,
        mono: true,
        href: archiveLink,
      };
    });

    return {
      id: makeCardId('wayback'),
      sourceId: 'wayback',
      sourceName: src.name,
      status: 'ok',
      summary:
        lang === 'ru'
          ? `Получено уникальных снимков: ${snapshots.length}.`
          : `Retrieved ${snapshots.length} unique archived snapshots.`,
      elapsedMs: res.elapsedMs,
      originalUrl,
      rows,
      raw: snapshots,
      checkedAt: nowIso(),
    };
  } catch {
    return {
      id: makeCardId('wayback'),
      sourceId: 'wayback',
      sourceName: src.name,
      status: 'error',
      summary: lang === 'ru' ? 'Ошибка разбора ответа Wayback CDX.' : 'Failed to parse Wayback CDX response.',
      elapsedMs: res.elapsedMs,
      originalUrl,
      checkedAt: nowIso(),
    };
  }
}

// ---------------------------------------------------------------------------
// 6. Shodan InternetDB Module (IP or auto-pivoted from Domain A record)
// ---------------------------------------------------------------------------
interface InternetDbData {
  ip: string;
  ports?: number[];
  hostnames?: string[];
  cpes?: string[];
  vulns?: string[];
  tags?: string[];
}

export async function checkInternetDb(
  ip: string,
  settings: AppSettings,
  lang: Language,
  signal?: AbortSignal
): Promise<ResultCardData> {
  const src = getSource('internetdb');
  const url = src.buildEndpoint!(ip);
  const originalUrl = src.buildOriginalUrl(ip);
  const res = await fetchViaProxy(url, settings, signal);

  if (!res.ok) {
    return {
      id: makeCardId('idb'),
      sourceId: 'internetdb',
      sourceName: `${src.name} (${ip})`,
      status: res.errorStatus || 'error',
      summary:
        res.errorStatus === 'empty'
          ? lang === 'ru'
            ? `IP ${ip} не проиндексирован в Shodan InternetDB.`
            : `IP ${ip} is not indexed in Shodan InternetDB.`
          : lang === 'ru'
            ? `InternetDB недоступен для ${ip} (${res.errorMessage || 'ошибка'}).`
            : `InternetDB unavailable for ${ip} (${res.errorMessage || 'error'}).`,
      elapsedMs: res.elapsedMs,
      originalUrl,
      checkedAt: nowIso(),
    };
  }

  try {
    const data = JSON.parse(res.text) as InternetDbData;
    const ports = Array.isArray(data.ports) ? data.ports : [];
    const vulns = Array.isArray(data.vulns) ? data.vulns : [];
    const hostnames = Array.isArray(data.hostnames) ? data.hostnames : [];
    const cpes = Array.isArray(data.cpes) ? data.cpes : [];
    const tags = Array.isArray(data.tags) ? data.tags : [];

    const rows: KeyValueRow[] = [
      { label: 'IP', value: data.ip || ip, mono: true },
      { label: lang === 'ru' ? 'Открытые порты' : 'Open ports', value: ports.length ? ports.join(', ') : '—', mono: true },
    ];
    if (hostnames.length > 0) rows.push({ label: 'Hostnames', value: hostnames.slice(0, 8).join(', '), mono: true });
    if (tags.length > 0) rows.push({ label: 'Tags', value: tags.join(', ') });
    if (cpes.length > 0) rows.push({ label: 'CPEs', value: cpes.slice(0, 6).join(', '), mono: true });
    if (vulns.length > 0) rows.push({ label: lang === 'ru' ? 'Известные CVE' : 'Known CVEs', value: vulns.slice(0, 12).join(', '), mono: true });

    const status: ResultStatus = vulns.length > 0 ? 'warning' : 'found';
    const summary =
      lang === 'ru'
        ? `Порты: ${ports.length} · CVE: ${vulns.length} · Hostnames: ${hostnames.length}`
        : `Ports: ${ports.length} · CVEs: ${vulns.length} · Hostnames: ${hostnames.length}`;

    const pivots: PivotAction[] = hostnames.slice(0, 10).map((h) => ({
      label: h,
      type: 'domain',
      value: h,
    }));

    return {
      id: makeCardId('idb'),
      sourceId: 'internetdb',
      sourceName: `${src.name} (${ip})`,
      status,
      summary,
      elapsedMs: res.elapsedMs,
      originalUrl,
      rows,
      tags,
      pivots,
      raw: data,
      checkedAt: nowIso(),
    };
  } catch {
    return {
      id: makeCardId('idb'),
      sourceId: 'internetdb',
      sourceName: `${src.name} (${ip})`,
      status: 'error',
      summary: lang === 'ru' ? 'Не удалось разобрать ответ InternetDB.' : 'Failed to parse InternetDB response.',
      elapsedMs: res.elapsedMs,
      originalUrl,
      checkedAt: nowIso(),
    };
  }
}

// ---------------------------------------------------------------------------
// 7. Reverse PTR lookup for IP
// ---------------------------------------------------------------------------
async function checkReverseDns(
  ip: string,
  settings: AppSettings,
  lang: Language,
  signal?: AbortSignal
): Promise<ResultCardData> {
  const started = performance.now();
  const isV4 = /^\d+\.\d+\.\d+\.\d+$/.test(ip);
  const arpa = isV4 ? `${ip.split('.').reverse().join('.')}.in-addr.arpa` : ip;
  const resp = isV4 ? await queryDoh(arpa, 'PTR', settings, signal) : null;
  const elapsedMs = Math.round(performance.now() - started);
  const ptrs = (resp?.Answer || [])
    .filter((a) => a.type === 12)
    .map((a) => a.data.replace(/\.$/, ''));

  return {
    id: makeCardId('ptr'),
    sourceId: 'dns',
    sourceName: 'Reverse DNS (PTR)',
    status: ptrs.length > 0 ? 'found' : isV4 ? 'empty' : 'link_only',
    summary:
      ptrs.length > 0
        ? lang === 'ru'
          ? `Найдено PTR-записей: ${ptrs.length}`
          : `Found ${ptrs.length} PTR record(s)`
        : isV4
          ? lang === 'ru'
            ? 'PTR-запись не задана.'
            : 'No PTR record configured.'
          : lang === 'ru'
            ? 'PTR через DoH автоматически доступен для IPv4.'
            : 'Automatic PTR lookup supports IPv4.',
    elapsedMs,
    originalUrl: `https://dns.google/query?name=${encodeURIComponent(arpa)}&type=PTR`,
    rows: ptrs.map((p) => ({
      label: 'PTR',
      value: p,
      mono: true,
      pivot: { label: 'Check domain', type: 'domain', value: p },
    })),
    pivots: ptrs.map((p) => ({ label: p, type: 'domain', value: p })),
    checkedAt: nowIso(),
  };
}

// ---------------------------------------------------------------------------
// 8. Combined Domain & IP orchestration
// ---------------------------------------------------------------------------
export async function checkDomainAll(
  domain: string,
  settings: AppSettings,
  lang: Language,
  onProgress: (card: ResultCardData) => void,
  signal?: AbortSignal
): Promise<ResultCardData[]> {
  const results: ResultCardData[] = [];
  const push = (card: ResultCardData) => {
    results.push(card);
    onProgress(card);
  };

  const tasks: Promise<void>[] = [];

  if (settings.modules.dns) {
    tasks.push(
      checkDns(domain, settings, lang, signal).then(async ({ card, ipv4s }) => {
        push(card);
        if (settings.modules.internetdb && ipv4s.length > 0) {
          // Auto-pivot up to first 2 resolved IPv4 addresses into Shodan InternetDB
          const uniqueIps = [...new Set(ipv4s)].slice(0, 2);
          await Promise.all(
            uniqueIps.map(async (ip) => {
              const idb = await checkInternetDb(ip, settings, lang, signal);
              push(idb);
            })
          );
        }
      })
    );
  }

  if (settings.modules.rdap) {
    tasks.push(checkRdap(domain, settings, lang, signal).then(push));
  }

  if (settings.modules.crtsh) {
    tasks.push(checkCrtSh(domain, settings, lang, signal).then(push));
  }

  if (settings.modules.wayback) {
    tasks.push(checkWayback(domain, settings, lang, signal).then(push));
  }

  await Promise.all(tasks);
  return results;
}

export async function checkIpAll(
  ip: string,
  settings: AppSettings,
  lang: Language,
  onProgress: (card: ResultCardData) => void,
  signal?: AbortSignal
): Promise<ResultCardData[]> {
  const results: ResultCardData[] = [];
  const push = (card: ResultCardData) => {
    results.push(card);
    onProgress(card);
  };

  const tasks: Promise<void>[] = [];
  if (settings.modules.internetdb) {
    tasks.push(checkInternetDb(ip, settings, lang, signal).then(push));
  }
  if (settings.modules.rdap) {
    tasks.push(checkRdap(ip, settings, lang, signal).then(push));
  }
  if (settings.modules.dns) {
    tasks.push(checkReverseDns(ip, settings, lang, signal).then(push));
  }
  if (settings.modules.wayback) {
    tasks.push(checkWayback(ip, settings, lang, signal).then(push));
  }
  await Promise.all(tasks);
  return results;
}

// ---------------------------------------------------------------------------
// 9. Email Module (Syntax + MX/SPF/DMARC + Disposable + Optional HIBP)
// ---------------------------------------------------------------------------
async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function checkEmailAll(
  rawEmail: string,
  settings: AppSettings,
  lang: Language,
  onProgress: (card: ResultCardData) => void,
  signal?: AbortSignal
): Promise<ResultCardData[]> {
  const results: ResultCardData[] = [];
  const push = (card: ResultCardData) => {
    results.push(card);
    onProgress(card);
  };

  const email = rawEmail.trim().toLowerCase();
  const syntaxOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);

  if (!syntaxOk) {
    const invalidCard: ResultCardData = {
      id: makeCardId('email'),
      sourceId: 'email',
      sourceName: lang === 'ru' ? 'Синтаксис Email' : 'Email Syntax',
      status: 'error',
      summary: lang === 'ru' ? 'Некорректный формат email-адреса.' : 'Invalid email address format.',
      elapsedMs: 1,
      originalUrl: `https://haveibeenpwned.com/`,
      checkedAt: nowIso(),
    };
    push(invalidCard);
    return results;
  }

  const [localPart, domain] = email.split('@');
  const isDisposable = DISPOSABLE_DOMAINS.has(domain);
  const isRelay = PRIVACY_RELAY_DOMAINS.has(domain);
  const canonicalLocal =
    domain === 'gmail.com' || domain === 'googlemail.com'
      ? localPart.split('+')[0].replace(/\./g, '')
      : localPart.split('+')[0];

  const gravatarHash = await sha256Hex(email);
  const syntaxRows: KeyValueRow[] = [
    { label: 'Normalized', value: `${canonicalLocal}@${domain}`, mono: true },
    { label: 'Domain', value: domain, mono: true, pivot: { label: 'Check domain', type: 'domain', value: domain } },
    { label: 'Disposable', value: isDisposable ? (lang === 'ru' ? 'Да (временная почта)' : 'Yes (temporary)') : (lang === 'ru' ? 'Нет' : 'No') },
  ];
  if (isRelay) {
    syntaxRows.push({ label: 'Relay', value: lang === 'ru' ? 'Почтовый релей / алиас' : 'Privacy relay / alias' });
  }
  if (localPart.includes('+')) {
    syntaxRows.push({ label: 'Plus alias', value: localPart.split('+').slice(1).join('+'), mono: true });
  }

  push({
    id: makeCardId('email-syn'),
    sourceId: 'email',
    sourceName: lang === 'ru' ? 'Синтаксис и disposable' : 'Syntax & Disposable',
    status: isDisposable ? 'warning' : 'ok',
    summary: isDisposable
      ? lang === 'ru'
        ? `Домен ${domain} похож на одноразовую почту.`
        : `${domain} is a known disposable email domain.`
      : isRelay
        ? lang === 'ru'
          ? `Используется приватный почтовый релей (${domain}).`
          : `Uses a privacy email relay (${domain}).`
        : lang === 'ru'
          ? `Формат корректен · домен ${domain} не в списке одноразовых.`
          : `Valid syntax · ${domain} is not in the disposable list.`,
    elapsedMs: 2,
    originalUrl: `https://gravatar.com/${gravatarHash}`,
    rows: syntaxRows,
    pivots: [{ label: domain, type: 'domain', value: domain }],
    links: [
      { label: 'Gravatar profile', url: `https://gravatar.com/${gravatarHash}` },
      { label: 'HaveIBeenPwned', url: `https://haveibeenpwned.com/account/${encodeURIComponent(email)}` },
    ],
    checkedAt: nowIso(),
  });

  // MX + SPF + DMARC via DoH
  const started = performance.now();
  const [mxRes, txtRes, dmarcRes] = await Promise.all([
    queryDoh(domain, 'MX', settings, signal),
    queryDoh(domain, 'TXT', settings, signal),
    queryDoh(`_dmarc.${domain}`, 'TXT', settings, signal),
  ]);
  const mx = (mxRes?.Answer || []).filter((a) => a.type === 15).map((a) => a.data.replace(/\.$/, ''));
  const spf = (txtRes?.Answer || [])
    .filter((a) => a.type === 16)
    .map((a) => a.data.replace(/^"|"$/g, ''))
    .filter((t) => t.toLowerCase().includes('v=spf1'));
  const dmarc = (dmarcRes?.Answer || [])
    .filter((a) => a.type === 16)
    .map((a) => a.data.replace(/^"|"$/g, ''));

  const mxRows: KeyValueRow[] = [
    ...mx.map((m) => ({ label: 'MX', value: m, mono: true })),
    ...spf.map((s) => ({ label: 'SPF', value: s, mono: true })),
    ...dmarc.map((d) => ({ label: 'DMARC', value: d, mono: true })),
  ];
  push({
    id: makeCardId('email-mx'),
    sourceId: 'dns',
    sourceName: 'MX / SPF / DMARC (DoH)',
    status: mx.length > 0 ? 'ok' : mxRes === null ? 'error' : 'warning',
    summary:
      mx.length > 0
        ? lang === 'ru'
          ? `Найдено MX-записей: ${mx.length} · SPF: ${spf.length ? 'есть' : 'нет'} · DMARC: ${dmarc.length ? 'есть' : 'нет'}`
          : `${mx.length} MX record(s) · SPF: ${spf.length ? 'present' : 'missing'} · DMARC: ${dmarc.length ? 'present' : 'missing'}`
        : mxRes === null
          ? lang === 'ru'
            ? 'Не удалось получить MX-записи (прокси недоступен).'
            : 'Failed to retrieve MX records.'
          : lang === 'ru'
            ? 'MX-записи отсутствуют — домен не принимает почту.'
            : 'No MX records found — domain does not accept mail.',
    elapsedMs: Math.round(performance.now() - started),
    originalUrl: `https://dns.google/query?name=${encodeURIComponent(domain)}&type=MX`,
    rows: mxRows,
    checkedAt: nowIso(),
  });

  // Optional HaveIBeenPwned (only if user supplied API key)
  const hibpSrc = getSource('hibp');
  const hibpOriginal = hibpSrc.buildOriginalUrl(email);
  const key = settings.hibpApiKey.trim();

  if (!key) {
    push({
      id: makeCardId('hibp'),
      sourceId: 'hibp',
      sourceName: hibpSrc.name,
      status: 'no_key',
      summary:
        lang === 'ru'
          ? 'API-ключ не указан — запрос не выполнялся. Добавьте свой ключ в Настройках или откройте ссылку.'
          : 'No API key configured — no request was sent. Add your key in Settings or open the link.',
      elapsedMs: 0,
      originalUrl: hibpOriginal,
      links: [{ label: lang === 'ru' ? 'Проверить на HIBP' : 'Check on HIBP', url: hibpOriginal }],
      checkedAt: nowIso(),
    });
  } else {
    const hStart = performance.now();
    const base = getProxyBase(settings);
    try {
      const resp = await fetch(
        `${base}/api/hibp?email=${encodeURIComponent(email)}&timeout=${settings.timeoutSec * 1000}`,
        {
          method: 'GET',
          signal,
          headers: { 'x-hibp-key': key },
        }
      );
      const elapsedMs = Math.round(performance.now() - hStart);
      if (resp.status === 401 || resp.status === 403) {
        push({
          id: makeCardId('hibp'),
          sourceId: 'hibp',
          sourceName: hibpSrc.name,
          status: 'error',
          summary: lang === 'ru' ? 'Ключ HIBP отклонён.' : 'HIBP API key was rejected.',
          elapsedMs,
          originalUrl: hibpOriginal,
          checkedAt: nowIso(),
        });
      } else if (resp.status === 429) {
        push({
          id: makeCardId('hibp'),
          sourceId: 'hibp',
          sourceName: hibpSrc.name,
          status: 'rate_limit',
          summary: lang === 'ru' ? 'Достигнут лимит запросов HIBP.' : 'HIBP rate limit reached.',
          elapsedMs,
          originalUrl: hibpOriginal,
          checkedAt: nowIso(),
        });
      } else if (!resp.ok) {
        push({
          id: makeCardId('hibp'),
          sourceId: 'hibp',
          sourceName: hibpSrc.name,
          status: 'error',
          summary: lang === 'ru' ? `Ошибка HIBP (HTTP ${resp.status}).` : `HIBP error (HTTP ${resp.status}).`,
          elapsedMs,
          originalUrl: hibpOriginal,
          checkedAt: nowIso(),
        });
      } else {
        const payload = (await resp.json()) as {
          status: 'clean' | 'breached';
          breaches: Array<{ Name: string; BreachDate?: string; DataClasses?: string[] }>;
        };
        const breaches = payload.breaches || [];
        push({
          id: makeCardId('hibp'),
          sourceId: 'hibp',
          sourceName: hibpSrc.name,
          status: breaches.length > 0 ? 'warning' : 'ok',
          summary:
            breaches.length > 0
              ? lang === 'ru'
                ? `Найдено утечек: ${breaches.length}`
                : `Found ${breaches.length} breach(es)`
              : lang === 'ru'
                ? 'В базе утечек HIBP адрес не найден.'
                : 'Not found in HIBP breach database.',
          elapsedMs,
          originalUrl: hibpOriginal,
          rows: breaches.slice(0, 15).map((b) => ({
            label: b.BreachDate || 'Breach',
            value: `${b.Name}${b.DataClasses?.length ? ` (${b.DataClasses.slice(0, 4).join(', ')})` : ''}`,
          })),
          raw: breaches,
          checkedAt: nowIso(),
        });
      }
    } catch {
      push({
        id: makeCardId('hibp'),
        sourceId: 'hibp',
        sourceName: hibpSrc.name,
        status: 'cors',
        summary: lang === 'ru' ? 'Не удалось связаться с прокси для HIBP.' : 'Unable to reach proxy for HIBP.',
        elapsedMs: Math.round(performance.now() - hStart),
        originalUrl: hibpOriginal,
        checkedAt: nowIso(),
      });
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// 10. Phone Module (libphonenumber-js offline, NO leak databases)
// ---------------------------------------------------------------------------
export function checkPhoneOffline(raw: string, lang: Language): ResultCardData {
  const started = performance.now();
  const parsed = parsePhoneNumberFromString(raw.trim());
  const digits = raw.replace(/\D/g, '');
  const elapsedMs = Math.max(1, Math.round(performance.now() - started));

  const searchLinks = [
    { label: 'Google Search', url: `https://www.google.com/search?q=${encodeURIComponent(`"${parsed?.formatInternational() || raw}"`)}` },
    { label: 'DuckDuckGo', url: `https://duckduckgo.com/?q=${encodeURIComponent(`"${parsed?.number || raw}"`)}` },
    ...(digits.length >= 7
      ? [
          { label: 'WhatsApp (wa.me)', url: `https://wa.me/${digits}` },
          { label: 'Telegram (t.me)', url: `https://t.me/+${digits}` },
        ]
      : []),
  ];

  if (!parsed) {
    return {
      id: makeCardId('phone'),
      sourceId: 'phone',
      sourceName: 'libphonenumber-js',
      status: 'warning',
      summary:
        lang === 'ru'
          ? 'Укажите номер в международном формате (например, +7 999 123-45-67).'
          : 'Enter the phone number with country code (e.g. +1 415 555 2671).',
      elapsedMs,
      originalUrl: searchLinks[0].url,
      links: searchLinks,
      checkedAt: nowIso(),
    };
  }

  const valid = parsed.isValid();
  const possible = parsed.isPossible();
  const rows: KeyValueRow[] = [
    { label: lang === 'ru' ? 'Валидный' : 'Valid', value: valid ? (lang === 'ru' ? 'Да' : 'Yes') : (lang === 'ru' ? 'Нет' : 'No') },
    { label: lang === 'ru' ? 'Возможный формат' : 'Possible', value: possible ? (lang === 'ru' ? 'Да' : 'Yes') : (lang === 'ru' ? 'Нет' : 'No') },
    { label: lang === 'ru' ? 'Код страны' : 'Country', value: parsed.country || `+${parsed.countryCallingCode}`, mono: true },
    { label: 'E.164', value: parsed.number, mono: true },
    { label: lang === 'ru' ? 'Международный' : 'International', value: parsed.formatInternational(), mono: true },
    { label: lang === 'ru' ? 'Национальный' : 'National', value: parsed.formatNational(), mono: true },
    { label: 'RFC3966', value: parsed.getURI(), mono: true },
  ];

  return {
    id: makeCardId('phone'),
    sourceId: 'phone',
    sourceName: 'libphonenumber-js',
    status: valid ? 'ok' : 'warning',
    summary: valid
      ? lang === 'ru'
        ? `Корректный номер (${parsed.country || `+${parsed.countryCallingCode}`}) · офлайн-проверка без баз номеров.`
        : `Valid number (${parsed.country || `+${parsed.countryCallingCode}`}) · offline check without leak databases.`
      : lang === 'ru'
        ? 'Формат распознан, но контрольная длина/шаблон не подтверждены.'
        : 'Format parsed, but validity checks did not pass.',
    elapsedMs,
    originalUrl: searchLinks[0].url,
    rows,
    links: searchLinks,
    checkedAt: nowIso(),
  };
}

// ---------------------------------------------------------------------------
// 11. Image Reverse Search Links (NO silent uploads)
// ---------------------------------------------------------------------------
export function buildImageLinks(raw: string, lang: Language): ResultCardData {
  const trimmed = raw.trim();
  const isUrl = /^https?:\/\/.+/i.test(trimmed);
  const enc = encodeURIComponent(trimmed);

  const links = isUrl
    ? [
        { label: 'Google Lens', url: `https://lens.google.com/uploadbyurl?url=${enc}` },
        { label: 'TinEye', url: `https://tineye.com/search?url=${enc}` },
        { label: 'Yandex Images', url: `https://yandex.com/images/search?rpt=imageview&url=${enc}` },
        { label: 'Bing Visual Search', url: `https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:${enc}` },
      ]
    : [
        { label: 'Google Lens', url: 'https://lens.google.com/' },
        { label: 'TinEye', url: 'https://tineye.com/' },
        { label: 'Yandex Images', url: 'https://yandex.com/images/' },
        { label: 'Bing Visual Search', url: 'https://www.bing.com/visualsearch' },
      ];

  return {
    id: makeCardId('image'),
    sourceId: 'image',
    sourceName: lang === 'ru' ? 'Обратный поиск изображений' : 'Reverse Image Search',
    status: 'link_only',
    summary: isUrl
      ? lang === 'ru'
        ? 'Ссылки сформированы для URL изображения. Ничего не загружалось автоматически.'
        : 'Direct lookup links prepared for your image URL. Nothing was uploaded automatically.'
      : lang === 'ru'
        ? 'Откройте любой сервис вручную — автоматическая загрузка файлов отключена для приватности.'
        : 'Open any service manually — automatic file uploads are disabled for privacy.',
    elapsedMs: 1,
    originalUrl: links[0].url,
    links,
    checkedAt: nowIso(),
  };
}

// ---------------------------------------------------------------------------
// 12. IMEI Module (Client-side Luhn + safe external links, NO scraping)
// ---------------------------------------------------------------------------
function checkLuhn(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function checkImeiOffline(raw: string, lang: Language): ResultCardData {
  const clean = raw.replace(/[\s-]/g, '');
  const isDigits15 = /^\d{15}$/.test(clean);
  const luhnOk = isDigits15 && checkLuhn(clean);
  const tac = isDigits15 ? clean.slice(0, 8) : '';
  const serial = isDigits15 ? clean.slice(8, 14) : '';
  const checkDigit = isDigits15 ? clean.slice(14) : '';

  const links = [
    { label: 'IMEI.info', url: `https://www.imei.info/?imei=${encodeURIComponent(clean)}` },
    { label: 'iUnlocker', url: 'https://iunlocker.com/check_imei.php' },
    { label: 'SNDeepinfo', url: `https://sndeep.info/en?imei=${encodeURIComponent(clean)}` },
    { label: 'Apple Check Coverage', url: 'https://checkcoverage.apple.com/' },
  ];

  const rows: KeyValueRow[] = isDigits15
    ? [
        { label: 'IMEI', value: clean, mono: true },
        { label: 'Luhn', value: luhnOk ? (lang === 'ru' ? 'Корректна' : 'Valid') : (lang === 'ru' ? 'Ошибка контрольной цифры' : 'Checksum failed') },
        { label: 'TAC', value: tac, mono: true },
        { label: 'SNR', value: serial, mono: true },
        { label: 'CD', value: checkDigit, mono: true },
      ]
    : [];

  return {
    id: makeCardId('imei'),
    sourceId: 'imei',
    sourceName: 'IMEI / Device',
    status: isDigits15 ? (luhnOk ? 'ok' : 'warning') : 'warning',
    summary: isDigits15
      ? luhnOk
        ? lang === 'ru'
          ? 'Контрольная сумма Luhn верна. Парсинг не выполняется — откройте публичные сервисы.'
          : 'Luhn checksum is valid. No scraping — open public lookup links.'
        : lang === 'ru'
          ? 'Длина 15 цифр, но контрольная сумма Luhn не сходится.'
          : '15 digits detected, but Luhn checksum failed.'
      : lang === 'ru'
        ? 'Ожидается 15 цифр IMEI. Вы всё равно можете перейти по ссылкам ниже.'
        : 'Expected 15 IMEI digits. External links are still available below.',
    elapsedMs: 1,
    originalUrl: links[0].url,
    rows,
    links,
    checkedAt: nowIso(),
  };
}

// ---------------------------------------------------------------------------
// 13. WhatsMyName Metadata & Batch Checker
// ---------------------------------------------------------------------------
export interface WmnMeta {
  totalSites: number;
  categories: Record<string, number>;
  fetchedAt: number;
  source: string;
}

export async function fetchWmnMeta(
  settings: AppSettings,
  signal?: AbortSignal
): Promise<WmnMeta> {
  const base = getProxyBase(settings);
  const resp = await fetch(`${base}/api/wmn/meta`, { signal });
  if (!resp.ok) throw new Error(`WMN_META_${resp.status}`);
  return (await resp.json()) as WmnMeta;
}

export interface UsernameBatchResponse {
  username: string;
  category: string;
  offset: number;
  limit: number;
  totalInCategory: number;
  hasMore: boolean;
  results: UsernameHit[];
}

export async function runUsernameBatch(
  username: string,
  category: string,
  offset: number,
  settings: AppSettings,
  signal?: AbortSignal
): Promise<UsernameBatchResponse> {
  const base = getProxyBase(settings);
  const limit = Math.max(8, Math.min(30, settings.wmnBatchSize || 24));
  const url = `${base}/api/username-check?username=${encodeURIComponent(username)}&category=${encodeURIComponent(category)}&offset=${offset}&limit=${limit}&timeout=${Math.min(6000, settings.timeoutSec * 1000)}`;
  const resp = await fetch(url, { signal });
  if (!resp.ok) {
    const body = await resp.json().catch(() => ({ message: `HTTP ${resp.status}` }));
    throw new Error(body.message || `HTTP ${resp.status}`);
  }
  return (await resp.json()) as UsernameBatchResponse;
}
