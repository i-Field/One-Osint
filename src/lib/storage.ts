import type { AppSettings, InvestigationRecord } from '../types/osint';

const SETTINGS_KEY = 'one_osint_settings_v1';
const HISTORY_KEY = 'one_osint_history_v1';
const MAX_HISTORY_ITEMS = 50;

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  language: 'ru',
  timeoutSec: 10,
  proxyBaseUrl: '',
  hibpApiKey: '',
  wmnBatchSize: 24,
  modules: {
    rdap: true,
    dns: true,
    crtsh: true,
    wayback: true,
    internetdb: true,
    wmn: true,
    email: true,
    phone: true,
    image: true,
    imei: true,
  },
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      modules: {
        ...DEFAULT_SETTINGS.modules,
        ...(parsed.modules || {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadHistory(): InvestigationRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InvestigationRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory(items: InvestigationRecord[]): void {
  try {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS))
    );
  } catch {
    // ignore quota errors
  }
}

export function formatRecordAsMarkdown(record: InvestigationRecord): string {
  const lines: string[] = [];
  lines.push(`# One OSINT Report: \`${record.value}\``);
  lines.push('');
  lines.push(`- **Type:** ${record.type}`);
  lines.push(`- **Checked at:** ${new Date(record.createdAt).toLocaleString()}`);
  lines.push('');

  for (const card of record.results) {
    lines.push(`## ${card.sourceName}`);
    lines.push(`- **Status:** ${card.status}`);
    lines.push(`- **Summary:** ${card.summary}`);
    lines.push(`- **Duration:** ${card.elapsedMs} ms`);
    lines.push(`- **Source:** ${card.originalUrl}`);
    if (card.rows && card.rows.length > 0) {
      lines.push('');
      lines.push('| Field | Value |');
      lines.push('| --- | --- |');
      for (const row of card.rows) {
        const cleanVal = String(row.value).replace(/\|/g, '\\|').replace(/\n/g, ' ');
        lines.push(`| ${row.label} | \`${cleanVal}\` |`);
      }
    }
    if (card.pivots && card.pivots.length > 0) {
      lines.push('');
      lines.push(`**Discovered pivots:** ${card.pivots.slice(0, 30).map((p) => `\`${p.value}\``).join(', ')}`);
    }
    lines.push('');
  }

  if (record.usernameHits && record.usernameHits.length > 0) {
    const found = record.usernameHits.filter((h) => h.status === 'found');
    lines.push(`## WhatsMyName (${found.length} found / ${record.usernameHits.length} checked)`);
    if (found.length > 0) {
      for (const hit of found) {
        lines.push(`- [${hit.name}](${hit.url}) (${hit.category}, HTTP ${hit.httpStatus})`);
      }
    } else {
      lines.push('_No confirmed matches in checked batches._');
    }
    lines.push('');
  }

  lines.push('---');
  lines.push('_Public data only. Generated locally by One OSINT Dashboard._');
  return lines.join('\n');
}

export function triggerFileDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeFilename(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 64) || 'report';
}
