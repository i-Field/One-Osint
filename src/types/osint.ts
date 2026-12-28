export type QueryType =
  | 'domain'
  | 'ip'
  | 'username'
  | 'email'
  | 'phone'
  | 'image'
  | 'imei';

export type Language = 'ru' | 'en';
export type ThemeMode = 'dark' | 'light';
export type NavTab = 'inspect' | 'shortcuts' | 'history' | 'deploy' | 'settings';

export type ResultStatus =
  | 'ok'
  | 'found'
  | 'warning'
  | 'empty'
  | 'error'
  | 'no_key'
  | 'rate_limit'
  | 'cors'
  | 'timeout'
  | 'link_only';

export interface PivotAction {
  label: string;
  type: QueryType;
  value: string;
}

export interface KeyValueRow {
  label: string;
  value: string;
  mono?: boolean;
  pivot?: PivotAction;
  href?: string;
}

export interface ResultCardData {
  id: string;
  sourceId: string;
  sourceName: string;
  status: ResultStatus;
  summary: string;
  elapsedMs: number;
  originalUrl: string;
  rows?: KeyValueRow[];
  tags?: string[];
  pivots?: PivotAction[];
  links?: { label: string; url: string }[];
  raw?: unknown;
  checkedAt: string;
}

export interface UsernameHit {
  name: string;
  category: string;
  url: string;
  checkUrl: string;
  status: 'found' | 'not_found' | 'blocked' | 'unknown';
  httpStatus: number;
  elapsedMs: number;
}

export interface InvestigationRecord {
  id: string;
  type: QueryType;
  value: string;
  createdAt: string;
  results: ResultCardData[];
  usernameHits?: UsernameHit[];
  usernameMeta?: {
    totalInCategory: number;
    checkedCount: number;
    category: string;
  };
}

export interface ModuleToggleMap {
  rdap: boolean;
  dns: boolean;
  crtsh: boolean;
  wayback: boolean;
  internetdb: boolean;
  wmn: boolean;
  email: boolean;
  phone: boolean;
  image: boolean;
  imei: boolean;
}

export interface AppSettings {
  theme: ThemeMode;
  language: Language;
  timeoutSec: number;
  proxyBaseUrl: string; // Empty means built-in /api/* proxy
  hibpApiKey: string; // Empty by default, stored only locally
  wmnBatchSize: number;
  modules: ModuleToggleMap;
}

export interface SourceDefinition {
  id: string;
  name: string;
  types: QueryType[];
  requiresKey: boolean;
  freeTier: boolean;
  description: {
    ru: string;
    en: string;
  };
  buildEndpoint?: (value: string) => string;
  buildOriginalUrl: (value: string) => string;
}
