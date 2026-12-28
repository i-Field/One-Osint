import { Moon, Sun } from 'lucide-react';
import { COPY } from '../lib/i18n';
import type { AppSettings, Language, ModuleToggleMap } from '../types/osint';

interface SettingsViewProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
}

const MODULE_LABELS: Record<Language, Array<{ key: keyof ModuleToggleMap; label: string }>> = {
  ru: [
    { key: 'rdap', label: 'RDAP / WHOIS' },
    { key: 'dns', label: 'DNS over HTTPS (A/MX/NS/TXT/CAA/DMARC)' },
    { key: 'crtsh', label: 'crt.sh (Certificate Transparency)' },
    { key: 'wayback', label: 'Wayback CDX' },
    { key: 'internetdb', label: 'Shodan InternetDB' },
    { key: 'wmn', label: 'WhatsMyName (username)' },
    { key: 'email', label: 'Email (MX / disposable / HIBP)' },
    { key: 'phone', label: 'Телефон (libphonenumber-js)' },
    { key: 'image', label: 'Изображения (Lens / TinEye / Yandex)' },
    { key: 'imei', label: 'IMEI / устройство (Luhn + ссылки)' },
  ],
  en: [
    { key: 'rdap', label: 'RDAP / WHOIS' },
    { key: 'dns', label: 'DNS over HTTPS (A/MX/NS/TXT/CAA/DMARC)' },
    { key: 'crtsh', label: 'crt.sh (Certificate Transparency)' },
    { key: 'wayback', label: 'Wayback CDX' },
    { key: 'internetdb', label: 'Shodan InternetDB' },
    { key: 'wmn', label: 'WhatsMyName (username)' },
    { key: 'email', label: 'Email (MX / disposable / HIBP)' },
    { key: 'phone', label: 'Phone (libphonenumber-js)' },
    { key: 'image', label: 'Images (Lens / TinEye / Yandex)' },
    { key: 'imei', label: 'IMEI / device (Luhn + links)' },
  ],
};

export function SettingsView({ settings, onChange }: SettingsViewProps) {
  const t = COPY[settings.language];

  const toggleModule = (key: keyof ModuleToggleMap) => {
    onChange({
      ...settings,
      modules: {
        ...settings.modules,
        [key]: !settings.modules[key],
      },
    });
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#101828] dark:text-[#F2F4F7]">
        {t.settingsTitle}
      </h1>

      <section className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] divide-y divide-[#F2F4F7] dark:divide-[#1C212A]">
        {/* Theme */}
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-sm font-medium text-[#101828] dark:text-[#F2F4F7]">
            {t.settingsTheme}
          </span>
          <div className="inline-flex p-1 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] w-fit">
            <button
              type="button"
              onClick={() => onChange({ ...settings, theme: 'dark' })}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                settings.theme === 'dark'
                  ? 'bg-white dark:bg-[#0B0D10] text-[#101828] dark:text-[#F2F4F7] shadow-sm'
                  : 'text-[#475467] dark:text-[#A6B0BF]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              {t.settingsDark}
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...settings, theme: 'light' })}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                settings.theme === 'light'
                  ? 'bg-white dark:bg-[#0B0D10] text-[#101828] dark:text-[#F2F4F7] shadow-sm'
                  : 'text-[#475467] dark:text-[#A6B0BF]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              {t.settingsLight}
            </button>
          </div>
        </div>

        {/* Language */}
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-sm font-medium text-[#101828] dark:text-[#F2F4F7]">
            {t.settingsLang}
          </span>
          <div className="inline-flex p-1 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] w-fit">
            <button
              type="button"
              onClick={() => onChange({ ...settings, language: 'ru' })}
              className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-medium cursor-pointer transition-colors ${
                settings.language === 'ru'
                  ? 'bg-white dark:bg-[#0B0D10] text-[#101828] dark:text-[#F2F4F7] shadow-sm'
                  : 'text-[#475467] dark:text-[#A6B0BF]'
              }`}
            >
              RU
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...settings, language: 'en' })}
              className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-medium cursor-pointer transition-colors ${
                settings.language === 'en'
                  ? 'bg-white dark:bg-[#0B0D10] text-[#101828] dark:text-[#F2F4F7] shadow-sm'
                  : 'text-[#475467] dark:text-[#A6B0BF]'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        {/* Timeout */}
        <div className="p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="timeout-range" className="text-sm font-medium text-[#101828] dark:text-[#F2F4F7]">
              {t.settingsTimeout}
            </label>
            <span className="font-mono tabular-nums text-sm text-teal-700 dark:text-teal-400">
              {settings.timeoutSec} s
            </span>
          </div>
          <input
            id="timeout-range"
            type="range"
            min={3}
            max={15}
            step={1}
            value={settings.timeoutSec}
            onChange={(e) => onChange({ ...settings, timeoutSec: Number(e.target.value) })}
            className="w-full accent-[#0EA5A4] cursor-pointer"
          />
        </div>

        {/* WMN batch size */}
        <div className="p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="batch-range" className="text-sm font-medium text-[#101828] dark:text-[#F2F4F7]">
              {t.settingsWmnBatch}
            </label>
            <span className="font-mono tabular-nums text-sm text-teal-700 dark:text-teal-400">
              {settings.wmnBatchSize}
            </span>
          </div>
          <input
            id="batch-range"
            type="range"
            min={8}
            max={30}
            step={2}
            value={settings.wmnBatchSize}
            onChange={(e) => onChange({ ...settings, wmnBatchSize: Number(e.target.value) })}
            className="w-full accent-[#0EA5A4] cursor-pointer"
          />
        </div>

        {/* Custom Proxy Base URL */}
        <div className="p-4 sm:p-5 space-y-2">
          <label htmlFor="proxy-url" className="block text-sm font-medium text-[#101828] dark:text-[#F2F4F7]">
            {t.settingsProxy}
          </label>
          <input
            id="proxy-url"
            type="url"
            inputMode="url"
            placeholder="https://one-osint-proxy.your-name.workers.dev"
            value={settings.proxyBaseUrl}
            onChange={(e) => onChange({ ...settings, proxyBaseUrl: e.target.value })}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#E4E7EC] dark:border-[#222730] bg-[#F7F8FA] dark:bg-[#0B0D10] text-sm font-mono text-[#101828] dark:text-[#F2F4F7] focus:outline-none focus:ring-2 focus:ring-[#0EA5A4]"
          />
          <p className="text-xs text-[#667085] dark:text-[#7B8596]">
            {t.settingsProxyHint}
          </p>
        </div>

        {/* Optional HIBP key */}
        <div className="p-4 sm:p-5 space-y-2">
          <label htmlFor="hibp-key" className="block text-sm font-medium text-[#101828] dark:text-[#F2F4F7]">
            {t.settingsHibp}
          </label>
          <div className="flex items-center gap-2">
            <input
              id="hibp-key"
              type="password"
              autoComplete="off"
              placeholder={settings.language === 'ru' ? 'Пусто по умолчанию' : 'Empty by default'}
              value={settings.hibpApiKey}
              onChange={(e) => onChange({ ...settings, hibpApiKey: e.target.value })}
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[#E4E7EC] dark:border-[#222730] bg-[#F7F8FA] dark:bg-[#0B0D10] text-sm font-mono text-[#101828] dark:text-[#F2F4F7] focus:outline-none focus:ring-2 focus:ring-[#0EA5A4]"
            />
            {settings.hibpApiKey && (
              <button
                type="button"
                onClick={() => onChange({ ...settings, hibpApiKey: '' })}
                className="min-h-[44px] px-3 rounded-xl border border-[#E4E7EC] dark:border-[#222730] text-xs font-medium text-rose-600 dark:text-rose-400 cursor-pointer whitespace-nowrap"
              >
                {t.settingsClearKey}
              </button>
            )}
          </div>
          <p className="text-xs text-[#667085] dark:text-[#7B8596]">
            {t.settingsHibpHint}
          </p>
        </div>
      </section>

      {/* Module Toggles */}
      <section className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] p-4 sm:p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-[#101828] dark:text-[#F2F4F7]">
          {t.settingsModules}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {MODULE_LABELS[settings.language].map((mod) => {
            const enabled = settings.modules[mod.key];
            return (
              <label
                key={mod.key}
                className="min-h-[46px] px-3.5 rounded-xl bg-[#F7F8FA] dark:bg-[#0B0D10] flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="text-xs sm:text-sm text-[#101828] dark:text-[#F2F4F7] truncate">
                  {mod.label}
                </span>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={() => toggleModule(mod.key)}
                  className="h-5 w-5 accent-[#0EA5A4] shrink-0 cursor-pointer"
                />
              </label>
            );
          })}
        </div>
      </section>
    </div>
  );
}
