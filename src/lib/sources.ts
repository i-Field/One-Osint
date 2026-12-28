import type { SourceDefinition } from '../types/osint';

export const SOURCE_REGISTRY: SourceDefinition[] = [
  {
    id: 'rdap',
    name: 'RDAP / WHOIS',
    types: ['domain', 'ip'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'Официальная регистрационная информация о домене, ASN и IP-блоке.',
      en: 'Authoritative registration record for domains, ASNs, and IP blocks.',
    },
    buildEndpoint: (value) =>
      /^\d+\.\d+\.\d+\.\d+$/.test(value) || value.includes(':')
        ? `https://rdap.org/ip/${encodeURIComponent(value)}`
        : `https://rdap.org/domain/${encodeURIComponent(value)}`,
    buildOriginalUrl: (value) =>
      /^\d+\.\d+\.\d+\.\d+$/.test(value) || value.includes(':')
        ? `https://rdap.org/ip/${encodeURIComponent(value)}`
        : `https://rdap.org/domain/${encodeURIComponent(value)}`,
  },
  {
    id: 'dns',
    name: 'DNS over HTTPS',
    types: ['domain', 'ip', 'email'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'A, AAAA, MX, NS, TXT, CNAME, SOA, CAA и _dmarc через Google DoH.',
      en: 'A, AAAA, MX, NS, TXT, CNAME, SOA, CAA and _dmarc via Google DoH.',
    },
    buildEndpoint: (value) => `https://dns.google/resolve?name=${encodeURIComponent(value)}&type=A`,
    buildOriginalUrl: (value) =>
      `https://dns.google/query?name=${encodeURIComponent(value)}`,
  },
  {
    id: 'crtsh',
    name: 'crt.sh',
    types: ['domain'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'Certificate Transparency: поиск субдоменов и издателей SSL.',
      en: 'Certificate Transparency logs: subdomain and issuer discovery.',
    },
    buildEndpoint: (value) =>
      `https://crt.sh/?q=${encodeURIComponent(`%.${value}`)}&output=json`,
    buildOriginalUrl: (value) =>
      `https://crt.sh/?q=${encodeURIComponent(value)}`,
  },
  {
    id: 'wayback',
    name: 'Wayback CDX',
    types: ['domain', 'ip'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'Архивные снимки страниц из Internet Archive.',
      en: 'Historical snapshots indexed in Internet Archive.',
    },
    buildEndpoint: (value) =>
      `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(value)}&output=json&limit=20&fl=timestamp,original,statuscode,mimetype&collapse=urlkey`,
    buildOriginalUrl: (value) =>
      `https://web.archive.org/web/*/${encodeURIComponent(value)}`,
  },
  {
    id: 'internetdb',
    name: 'Shodan InternetDB',
    types: ['ip', 'domain'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'Открытые порты, хостнеймы, CPE и известные CVE без ключа.',
      en: 'Open ports, hostnames, CPEs, and known CVEs without an API key.',
    },
    buildEndpoint: (ip) => `https://internetdb.shodan.io/${encodeURIComponent(ip)}`,
    buildOriginalUrl: (ip) => `https://www.shodan.io/host/${encodeURIComponent(ip)}`,
  },
  {
    id: 'wmn',
    name: 'WhatsMyName',
    types: ['username'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'Открытая база проверок никнеймов WebBreacher/WhatsMyName.',
      en: 'Open WebBreacher/WhatsMyName username enumeration dataset.',
    },
    buildOriginalUrl: (value) =>
      `https://whatsmyname.app/?q=${encodeURIComponent(value)}`,
  },
  {
    id: 'hibp',
    name: 'HaveIBeenPwned',
    types: ['email'],
    requiresKey: true,
    freeTier: false,
    description: {
      ru: 'Проверка утечек только при наличии собственного API-ключа.',
      en: 'Breach lookup called only when you supply your own API key.',
    },
    buildOriginalUrl: (value) =>
      `https://haveibeenpwned.com/account/${encodeURIComponent(value)}`,
  },
  {
    id: 'phone',
    name: 'libphonenumber-js',
    types: ['phone'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'Локальная офлайн-валидация и форматирование без баз номеров.',
      en: 'Offline local validation and formatting with no phone databases.',
    },
    buildOriginalUrl: (value) =>
      `https://www.google.com/search?q=${encodeURIComponent(`"${value}"`)}`,
  },
  {
    id: 'image',
    name: 'Reverse Image Search',
    types: ['image'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'Прямые ссылки на Google Lens, TinEye, Yandex Images и Bing.',
      en: 'Direct action links to Google Lens, TinEye, Yandex Images, and Bing.',
    },
    buildOriginalUrl: (value) =>
      value.startsWith('http')
        ? `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(value)}`
        : 'https://lens.google.com/',
  },
  {
    id: 'imei',
    name: 'IMEI / Device Links',
    types: ['imei'],
    requiresKey: false,
    freeTier: true,
    description: {
      ru: 'Проверка контрольной суммы Luhn + ссылки IMEI.info, iUnlocker, SNDeepinfo.',
      en: 'Luhn checksum check + links to IMEI.info, iUnlocker, SNDeepinfo.',
    },
    buildOriginalUrl: (value) =>
      `https://www.imei.info/?imei=${encodeURIComponent(value)}`,
  },
];

export function getSource(id: string): SourceDefinition {
  const found = SOURCE_REGISTRY.find((s) => s.id === id);
  if (!found) {
    throw new Error(`Unknown source: ${id}`);
  }
  return found;
}
