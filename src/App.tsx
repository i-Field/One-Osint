import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  Download,
  FileCode2,
  History,
  Loader2,
  Moon,
  Search,
  Settings,
  Smartphone,
  Square,
  Sun,
  WifiOff,
  Zap,
} from 'lucide-react';
import { DeployKitView } from './components/DeployKitView';
import heroArtwork from './assets/images/osint_editorial_hero_1798469066402.jpg';
import { HistoryView } from './components/HistoryView';
import { ImageInspector } from './components/ImageInspector';
import { ResultCard } from './components/ResultCard';
import { SettingsView } from './components/SettingsView';
import { ShortcutsView } from './components/ShortcutsView';
import { UsernamePanel } from './components/UsernamePanel';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWA';
import { COPY, TYPE_LABELS } from './lib/i18n';
import {
  buildImageLinks,
  checkDomainAll,
  checkEmailAll,
  checkImeiOffline,
  checkIpAll,
  checkPhoneOffline,
  detectQueryType,
  fetchWmnMeta,
  normalizeTarget,
  runUsernameBatch,
  type WmnMeta,
} from './lib/modules';
import {
  formatRecordAsMarkdown,
  loadHistory,
  loadSettings,
  sanitizeFilename,
  saveHistory,
  saveSettings,
  triggerFileDownload,
} from './lib/storage';
import type {
  AppSettings,
  InvestigationRecord,
  NavTab,
  PivotAction,
  QueryType,
  ResultCardData,
  UsernameHit,
} from './types/osint';

const QUERY_TYPES: QueryType[] = [
  'domain',
  'ip',
  'username',
  'email',
  'phone',
  'image',
  'imei',
];

const SAMPLE_TARGETS: Array<{ type: QueryType; value: string }> = [
  { type: 'domain', value: 'github.com' },
  { type: 'ip', value: '1.1.1.1' },
  { type: 'username', value: 'torvalds' },
  { type: 'email', value: 'demo@mailinator.com' },
  { type: 'phone', value: '+1 415 555 2671' },
  { type: 'imei', value: '490154203237518' },
];

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [history, setHistory] = useState<InvestigationRecord[]>(() => loadHistory());
  const [tab, setTab] = useState<NavTab>('inspect');

  const [queryType, setQueryType] = useState<QueryType>('domain');
  const [queryValue, setQueryValue] = useState<string>('');
  const [activeTarget, setActiveTarget] = useState<{ type: QueryType; value: string } | null>(null);
  const [results, setResults] = useState<ResultCardData[]>([]);
  const [isRunning, setIsRunning] = useState(false);

  // WhatsMyName state
  const [wmnMeta, setWmnMeta] = useState<WmnMeta | null>(null);
  const [wmnCategory, setWmnCategory] = useState<string>('priority');
  const [wmnHits, setWmnHits] = useState<UsernameHit[]>([]);
  const [wmnTotal, setWmnTotal] = useState<number>(0);
  const [wmnHasMore, setWmnHasMore] = useState<boolean>(false);
  const [wmnError, setWmnError] = useState<string | null>(null);
  const [wmnLoading, setWmnLoading] = useState<boolean>(false);

  const [copiedReport, setCopiedReport] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [autoDetectedNotice, setAutoDetectedNotice] = useState<QueryType | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const bootedFromUrlRef = useRef(false);

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const lang = settings.language;
  const t = COPY[lang];

  // Sync theme & html lang & theme-color meta
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.lang = settings.language;
    const themeMeta = document.getElementById('theme-color-meta');
    if (themeMeta) {
      themeMeta.setAttribute('content', settings.theme === 'dark' ? '#0B0D10' : '#F7F8FA');
    }
    saveSettings(settings);
  }, [settings]);

  // Load WhatsMyName categories once when needed
  useEffect(() => {
    if (queryType !== 'username' || wmnMeta) return;
    const controller = new AbortController();
    fetchWmnMeta(settings, controller.signal)
      .then((meta) => setWmnMeta(meta))
      .catch(() => undefined);
    return () => controller.abort();
  }, [queryType, wmnMeta, settings]);

  const upsertHistory = useCallback((record: InvestigationRecord) => {
    setHistory((prev) => {
      const next = [record, ...prev.filter((h) => h.id !== record.id)].slice(0, 50);
      saveHistory(next);
      return next;
    });
  }, []);

  const stopRunning = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
    setWmnLoading(false);
  };

  const runUsernameCheck = useCallback(
    async (
      username: string,
      category: string,
      offset: number,
      append: boolean,
      signal?: AbortSignal
    ) => {
      setWmnLoading(true);
      setWmnError(null);
      try {
        const resp = await runUsernameBatch(username, category, offset, settings, signal);
        setWmnTotal(resp.totalInCategory);
        setWmnHasMore(resp.hasMore);
        setWmnHits((prev) => {
          const next = append ? [...prev, ...resp.results] : resp.results;
          upsertHistory({
            id: `wmn-${username}`,
            type: 'username',
            value: username,
            createdAt: new Date().toISOString(),
            results: [],
            usernameHits: next,
            usernameMeta: {
              totalInCategory: resp.totalInCategory,
              checkedCount: next.length,
              category,
            },
          });
          return next;
        });
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setWmnError(
            lang === 'ru'
              ? 'Не удалось выполнить проверку WhatsMyName. Проверьте сеть или URL прокси.'
              : 'WhatsMyName check failed. Check your network or proxy URL.'
          );
        }
      } finally {
        setWmnLoading(false);
      }
    },
    [lang, settings, upsertHistory]
  );

  const executeCheck = useCallback(
    async (type: QueryType, rawValue: string) => {
      const normalized = normalizeTarget(type, rawValue);
      if (!normalized && type !== 'image') return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setTab('inspect');
      setQueryType(type);
      setQueryValue(normalized);
      setActiveTarget({ type, value: normalized || 'local-image' });
      setResults([]);
      setWmnHits([]);
      setWmnTotal(0);
      setWmnHasMore(false);
      setWmnError(null);
      setIsRunning(true);

      const recordId = `${type}-${normalized || 'image'}-${Date.now()}`;
      const collected: ResultCardData[] = [];
      const push = (card: ResultCardData) => {
        collected.push(card);
        setResults([...collected]);
      };

      try {
        if (type === 'domain') {
          await checkDomainAll(normalized, settings, lang, push, controller.signal);
        } else if (type === 'ip') {
          await checkIpAll(normalized, settings, lang, push, controller.signal);
        } else if (type === 'email') {
          await checkEmailAll(normalized, settings, lang, push, controller.signal);
        } else if (type === 'phone') {
          push(checkPhoneOffline(normalized, lang));
        } else if (type === 'image') {
          push(buildImageLinks(normalized, lang));
        } else if (type === 'imei') {
          push(checkImeiOffline(normalized, lang));
        } else if (type === 'username') {
          await runUsernameCheck(normalized, wmnCategory, 0, false, controller.signal);
        }

        if (type !== 'username' && collected.length > 0) {
          upsertHistory({
            id: recordId,
            type,
            value: normalized || 'image',
            createdAt: new Date().toISOString(),
            results: collected,
          });
        }
      } finally {
        if (abortRef.current === controller) {
          setIsRunning(false);
        }
      }
    },
    [lang, runUsernameCheck, settings, upsertHistory, wmnCategory]
  );

  // Handle URL parameters & iOS Shortcuts launch
  useEffect(() => {
    if (bootedFromUrlRef.current) return;
    bootedFromUrlRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const paramType = params.get('type') as QueryType | null;
    const paramValue = params.get('value') || params.get('url') || params.get('text') || '';
    const shouldRun = params.get('run') === '1' || params.get('action') === 'check';

    if (paramType && QUERY_TYPES.includes(paramType)) {
      setQueryType(paramType);
      if (paramValue) {
        setQueryValue(paramValue);
        if (shouldRun) {
          void executeCheck(paramType, paramValue);
        }
      }
    } else if (paramValue) {
      const detected = detectQueryType(paramValue) || 'domain';
      setQueryType(detected);
      setQueryValue(paramValue);
      if (shouldRun) {
        void executeCheck(detected, paramValue);
      }
    }
  }, [executeCheck]);

  const handleInputChange = (val: string) => {
    setQueryValue(val);
    const detected = detectQueryType(val);
    if (detected && detected !== queryType) {
      setAutoDetectedNotice(detected);
    } else {
      setAutoDetectedNotice(null);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const targetType = autoDetectedNotice && !queryValue.includes(' ') ? autoDetectedNotice : queryType;
    if (autoDetectedNotice && targetType === autoDetectedNotice) {
      setQueryType(targetType);
      setAutoDetectedNotice(null);
    }
    void executeCheck(targetType, queryValue);
  };

  const handlePivot = (pivot: PivotAction) => {
    void executeCheck(pivot.type, pivot.value);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCategoryChange = (nextCat: string) => {
    setWmnCategory(nextCat);
    if (activeTarget?.type === 'username' && activeTarget.value) {
      void runUsernameCheck(activeTarget.value, nextCat, 0, false);
    }
  };

  const buildCurrentRecord = (): InvestigationRecord | null => {
    if (!activeTarget) return null;
    if (results.length === 0 && wmnHits.length === 0) return null;
    return {
      id: `${activeTarget.type}-${activeTarget.value}-export`,
      type: activeTarget.type,
      value: activeTarget.value,
      createdAt: new Date().toISOString(),
      results,
      usernameHits: wmnHits.length > 0 ? wmnHits : undefined,
      usernameMeta:
        wmnHits.length > 0
          ? { totalInCategory: wmnTotal, checkedCount: wmnHits.length, category: wmnCategory }
          : undefined,
    };
  };

  const handleCopyReport = async () => {
    const rec = buildCurrentRecord();
    if (!rec) return;
    try {
      await navigator.clipboard.writeText(formatRecordAsMarkdown(rec));
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleExportJson = () => {
    const rec = buildCurrentRecord();
    if (!rec) return;
    triggerFileDownload(
      `osint-${sanitizeFilename(rec.value)}.json`,
      JSON.stringify(rec, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleExportMarkdown = () => {
    const rec = buildCurrentRecord();
    if (!rec) return;
    triggerFileDownload(
      `osint-${sanitizeFilename(rec.value)}.md`,
      formatRecordAsMarkdown(rec),
      'text/markdown;charset=utf-8'
    );
  };

  const handleSaveCurrent = () => {
    const rec = buildCurrentRecord();
    if (!rec) return;
    upsertHistory({ ...rec, id: `${rec.type}-${rec.value}-${Date.now()}` });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1600);
  };

  const handleOpenHistoryRecord = (rec: InvestigationRecord) => {
    setQueryType(rec.type);
    setQueryValue(rec.value);
    setActiveTarget({ type: rec.type, value: rec.value });
    setResults(rec.results || []);
    setWmnHits(rec.usernameHits || []);
    setWmnTotal(rec.usernameMeta?.totalInCategory || rec.usernameHits?.length || 0);
    if (rec.usernameMeta?.category) setWmnCategory(rec.usernameMeta.category);
    setWmnHasMore(false);
    setTab('inspect');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRunShortcut = (type: QueryType, value: string, action?: 'save') => {
    if (action === 'save') {
      handleSaveCurrent();
      if (!activeTarget) void executeCheck(type, value);
      return;
    }
    if (type === 'image' && !value) {
      setTab('inspect');
      setQueryType('image');
      setQueryValue('');
      setActiveTarget({ type: 'image', value: 'local-image' });
      setResults([buildImageLinks('', lang)]);
      return;
    }
    void executeCheck(type, value);
  };

  const hasCurrentOutput = results.length > 0 || wmnHits.length > 0;

  const navItems: Array<{ id: NavTab; label: string; Icon: typeof Search }> = [
    { id: 'inspect', label: t.nav.inspect, Icon: Search },
    { id: 'shortcuts', label: t.nav.shortcuts, Icon: Zap },
    { id: 'history', label: t.nav.history, Icon: History },
    { id: 'deploy', label: t.nav.deploy, Icon: FileCode2 },
    { id: 'settings', label: t.nav.settings, Icon: Settings },
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-[#F7F8FA] dark:bg-[#0B0D10] text-[#101828] dark:text-[#F2F4F7] transition-colors">
      {/* Compact Sticky Header — 3-Zone Contract */}
      <header className="sticky top-0 z-30 pt-safe border-b border-[#E4E7EC] dark:border-[#222730] bg-[#F7F8FA]/88 dark:bg-[#0B0D10]/88 backdrop-blur-md">
        <div className="max-w-6xl mx-auto h-[52px] px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="./"
            onClick={(e) => {
              e.preventDefault();
              setTab('inspect');
            }}
            className="font-display text-[17px] font-bold tracking-[-0.02em] text-[#101828] dark:text-[#F2F4F7] whitespace-nowrap shrink-0"
          >
            {t.appName}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#475467] dark:text-[#A6B0BF]">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  tab === item.id
                    ? 'text-[#101828] dark:text-[#F2F4F7] border-[#0EA5A4]'
                    : 'border-transparent hover:text-[#101828] dark:hover:text-[#F2F4F7]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {!isInstalled && isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#0EA5A4] hover:bg-[#0D9488] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Smartphone className="h-3.5 w-3.5" />
                {t.installApp}
              </button>
            ) : !isInstalled && isIOS ? (
              <button
                type="button"
                onClick={() => setShowIosGuide(true)}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#0EA5A4] hover:bg-[#0D9488] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Smartphone className="h-3.5 w-3.5" />
                {t.installApp}
              </button>
            ) : (
              <button
                type="button"
                aria-label={t.settingsTheme}
                onClick={() =>
                  setSettings((prev) => ({
                    ...prev,
                    theme: prev.theme === 'dark' ? 'light' : 'dark',
                  }))
                }
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#475467] dark:text-[#A6B0BF] hover:bg-[#E4E7EC]/60 dark:hover:bg-[#191D24] transition-colors cursor-pointer"
              >
                {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-8 pb-28 md:pb-12">
        {!isOnline && (
          <div className="mb-4 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs sm:text-sm font-medium text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>{t.offlineBanner}</span>
          </div>
        )}

        {tab === 'inspect' && (
          <div className="space-y-6">
            {/* Hero Query Panel */}
            <section className="space-y-4">
              <div className="relative overflow-hidden rounded-3xl border border-[#E4E7EC] dark:border-[#222730] bg-[#0B0D10] min-h-[168px] sm:min-h-[204px] flex items-end">
                <img
                  src={heroArtwork}
                  alt={lang === 'ru' ? 'Авторская иллюстрация One OSINT Dashboard: оптические линзы и координатные кольца' : 'One OSINT Dashboard bespoke editorial illustration'}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover object-right opacity-90"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
                <div
                  className="absolute inset-0 bg-gradient-to-r from-[#0B0D10]/95 via-[#0B0D10]/78 to-[#0B0D10]/25"
                  aria-hidden="true"
                />
                <div className="relative z-10 p-5 sm:p-7 max-w-2xl">
                  <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-[-0.025em] text-[#F2F4F7]">
                    {t.heroTitle}
                  </h1>
                  <p className="mt-2 text-sm sm:text-[15px] text-[#C8D0DC] leading-relaxed">
                    {t.heroSubtitle}
                  </p>
                </div>
              </div>

              {/* Type Selector — scrollable segmented row */}
              <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#ECEFF3] dark:bg-[#13161B] border border-[#E4E7EC] dark:border-[#222730] overflow-x-auto no-scrollbar w-full sm:w-fit">
                {QUERY_TYPES.map((qt) => (
                  <button
                    key={qt}
                    type="button"
                    onClick={() => {
                      setQueryType(qt);
                      setAutoDetectedNotice(null);
                    }}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      queryType === qt
                        ? 'bg-white dark:bg-[#1D222B] text-[#101828] dark:text-[#F2F4F7] shadow-sm'
                        : 'text-[#475467] dark:text-[#A6B0BF] hover:text-[#101828] dark:hover:text-[#F2F4F7]'
                    }`}
                  >
                    {TYPE_LABELS[lang][qt]}
                  </button>
                ))}
              </div>

              {/* Main Search Form */}
              <form
                onSubmit={handleSubmit}
                className="flex flex-col sm:flex-row gap-2.5 items-stretch"
              >
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-[#667085] dark:text-[#7B8596] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="search"
                    value={queryValue}
                    onChange={(e) => handleInputChange(e.target.value)}
                    placeholder={t.inputPlaceholder[queryType]}
                    className="w-full min-h-[50px] pl-11 pr-4 rounded-2xl border border-[#D0D5DD] dark:border-[#2F3642] bg-white dark:bg-[#13161B] text-[15px] font-mono text-[#101828] dark:text-[#F2F4F7] placeholder:text-[#98A2B3] dark:placeholder:text-[#5B6474] focus:outline-none focus:ring-2 focus:ring-[#0EA5A4] focus:border-transparent transition-shadow"
                  />
                </div>

                {isRunning ? (
                  <button
                    type="button"
                    onClick={stopRunning}
                    className="min-h-[50px] px-6 rounded-2xl bg-rose-600 hover:bg-rose-700 text-sm font-semibold text-white inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    <Square className="h-4 w-4 fill-current" />
                    {t.stop}
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="min-h-[50px] px-6 rounded-2xl bg-[#0EA5A4] hover:bg-[#0D9488] active:scale-[0.99] text-sm font-semibold text-white inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-all"
                  >
                    {t.checkAll}
                  </button>
                )}
              </form>

              {autoDetectedNotice && (
                <div className="flex items-center gap-2 text-xs text-[#475467] dark:text-[#A6B0BF]">
                  <span>{t.autoDetected}:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setQueryType(autoDetectedNotice);
                      setAutoDetectedNotice(null);
                    }}
                    className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    {TYPE_LABELS[lang][autoDetectedNotice]}
                  </button>
                </div>
              )}

              {/* Quick sample triggers */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-[#667085] dark:text-[#7B8596]">
                <span>{t.quickSamples}:</span>
                {SAMPLE_TARGETS.map((s) => (
                  <button
                    key={`${s.type}-${s.value}`}
                    type="button"
                    onClick={() => void executeCheck(s.type, s.value)}
                    className="font-mono text-[#475467] dark:text-[#A6B0BF] hover:text-teal-600 dark:hover:text-teal-400 underline underline-offset-2 decoration-[#D0D5DD] dark:decoration-[#2F3642] cursor-pointer"
                  >
                    {s.value}
                  </button>
                ))}
              </div>
            </section>

            {/* Local Image Inspector when image tab active */}
            {queryType === 'image' && <ImageInspector lang={lang} />}

            {/* Action toolbar for current results */}
            {hasCurrentOutput && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E4E7EC] dark:border-[#222730]">
                <p className="text-xs sm:text-sm font-mono text-[#475467] dark:text-[#A6B0BF] truncate">
                  {activeTarget ? `${TYPE_LABELS[lang][activeTarget.type]} · ${activeTarget.value}` : ''}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveCurrent}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#13161B] border border-[#E4E7EC] dark:border-[#222730] text-xs font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F2F4F7] dark:hover:bg-[#191D24]"
                  >
                    {savedNotice ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                    {savedNotice ? t.saved : t.saveResult}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyReport}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#13161B] border border-[#E4E7EC] dark:border-[#222730] text-xs font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F2F4F7] dark:hover:bg-[#191D24]"
                  >
                    {copiedReport ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedReport ? t.copied : t.copyReport}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#13161B] border border-[#E4E7EC] dark:border-[#222730] text-xs font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F2F4F7] dark:hover:bg-[#191D24]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleExportMarkdown}
                    className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#13161B] border border-[#E4E7EC] dark:border-[#222730] text-xs font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F2F4F7] dark:hover:bg-[#191D24]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Markdown
                  </button>
                </div>
              </div>
            )}

            {/* WhatsMyName live username results */}
            {activeTarget?.type === 'username' && (wmnHits.length > 0 || wmnLoading || wmnError) && (
              <UsernamePanel
                username={activeTarget.value}
                lang={lang}
                hits={wmnHits}
                meta={wmnMeta}
                category={wmnCategory}
                onCategoryChange={handleCategoryChange}
                totalInCategory={wmnTotal}
                hasMore={wmnHasMore}
                isLoading={wmnLoading}
                error={wmnError}
                onLoadMore={() =>
                  void runUsernameCheck(activeTarget.value, wmnCategory, wmnHits.length, true)
                }
              />
            )}

            {/* Result Cards Grid */}
            {results.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                {results.map((card) => (
                  <ResultCard
                    key={card.id}
                    card={card}
                    lang={lang}
                    onPivot={handlePivot}
                  />
                ))}
              </div>
            )}

            {isRunning && results.length === 0 && activeTarget?.type !== 'username' && (
              <div className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] p-8 flex items-center justify-center gap-3 text-sm text-[#475467] dark:text-[#A6B0BF]">
                <Loader2 className="h-5 w-5 animate-spin text-[#0EA5A4]" />
                <span>{t.checking}</span>
              </div>
            )}

            {!hasCurrentOutput && !isRunning && queryType !== 'image' && (
              <div className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] p-8 sm:p-10 text-center space-y-2">
                <p className="font-display text-base font-semibold text-[#101828] dark:text-[#F2F4F7]">
                  {t.noResultsYet}
                </p>
                <p className="text-sm text-[#667085] dark:text-[#7B8596] max-w-lg mx-auto">
                  {t.noResultsHint}
                </p>
              </div>
            )}

            {/* Quiet Ethics Footer */}
            <p className="pt-2 text-center text-xs text-[#667085] dark:text-[#7B8596]">
              {t.disclaimerShort}
            </p>
          </div>
        )}

        {tab === 'shortcuts' && (
          <ShortcutsView lang={lang} onRunShortcut={handleRunShortcut} />
        )}

        {tab === 'history' && (
          <HistoryView
            lang={lang}
            history={history}
            onOpenRecord={handleOpenHistoryRecord}
            onDeleteRecord={(id) => {
              const next = history.filter((h) => h.id !== id);
              setHistory(next);
              saveHistory(next);
            }}
            onClearAll={() => {
              setHistory([]);
              saveHistory([]);
            }}
          />
        )}

        {tab === 'deploy' && <DeployKitView lang={lang} />}

        {tab === 'settings' && (
          <SettingsView settings={settings} onChange={setSettings} />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb Zone) */}
      <nav
        aria-label="Primary"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[#E4E7EC] dark:border-[#222730] bg-[#F7F8FA]/92 dark:bg-[#0B0D10]/92 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-5 h-[58px]">
          {navItems.map((item) => {
            const Icon = item.Icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                  active
                    ? 'text-[#0D9488] dark:text-[#0EA5A4]'
                    : 'text-[#667085] dark:text-[#7B8596]'
                }`}
              >
                <Icon className="h-[20px] w-[20px]" />
                <span className="text-[10px] font-medium tracking-tight truncate max-w-[68px]">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* iOS Safari Add to Home Screen Guide Modal */}
      {showIosGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          onClick={() => setShowIosGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] p-6 space-y-4 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-lg font-semibold text-[#101828] dark:text-[#F2F4F7]">
              {t.installIosTitle}
            </h2>
            <div className="space-y-2 text-sm text-[#475467] dark:text-[#A6B0BF] leading-relaxed">
              <p>{t.installIosStep1}</p>
              <p>{t.installIosStep2}</p>
              <p>{t.installIosStep3}</p>
            </div>
            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="w-full min-h-[46px] rounded-xl bg-[#0EA5A4] hover:bg-[#0D9488] text-sm font-medium text-white cursor-pointer"
            >
              {t.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
