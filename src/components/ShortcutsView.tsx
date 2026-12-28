import { useState } from 'react';
import { Check, Copy, Play } from 'lucide-react';
import { COPY } from '../lib/i18n';
import type { Language, QueryType } from '../types/osint';

interface ShortcutsViewProps {
  lang: Language;
  onRunShortcut: (type: QueryType, value: string, action?: 'save') => void;
}

export function ShortcutsView({ lang, onRunShortcut }: ShortcutsViewProps) {
  const t = COPY[lang];
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname.endsWith('/') ? window.location.pathname : window.location.pathname.replace(/\/[^/]*$/, '/')}`
      : 'https://your-domain.pages.dev/';

  const items: Array<{
    id: string;
    title: string;
    type: QueryType;
    sample: string;
    action?: 'save';
    nativeScheme: string;
    pwaUrl: string;
  }> = [
    {
      id: 'domain',
      title: t.shortcutActions.domain,
      type: 'domain',
      sample: 'example.com',
      nativeScheme: 'oneosint://check?type=domain&value=example.com',
      pwaUrl: `${baseUrl}?type=domain&value=example.com&run=1`,
    },
    {
      id: 'username',
      title: t.shortcutActions.username,
      type: 'username',
      sample: 'torvalds',
      nativeScheme: 'oneosint://check?type=username&value=torvalds',
      pwaUrl: `${baseUrl}?type=username&value=torvalds&run=1`,
    },
    {
      id: 'email',
      title: t.shortcutActions.email,
      type: 'email',
      sample: 'test@example.com',
      nativeScheme: 'oneosint://check?type=email&value=test@example.com',
      pwaUrl: `${baseUrl}?type=email&value=test@example.com&run=1`,
    },
    {
      id: 'lens',
      title: t.shortcutActions.lens,
      type: 'image',
      sample: '',
      nativeScheme: 'oneosint://check?type=image&value=',
      pwaUrl: `${baseUrl}?type=image`,
    },
    {
      id: 'save',
      title: t.shortcutActions.save,
      type: 'domain',
      sample: 'example.com',
      action: 'save',
      nativeScheme: 'oneosint://save?type=domain&value=example.com',
      pwaUrl: `${baseUrl}?type=domain&value=example.com&action=save`,
    },
  ];

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#101828] dark:text-[#F2F4F7]">
          {t.shortcutsTitle}
        </h1>
        <p className="mt-2 text-sm sm:text-[15px] text-[#475467] dark:text-[#A6B0BF] max-w-2xl leading-relaxed">
          {t.shortcutsSubtitle}
        </p>
      </div>

      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-5">
        <h2 className="font-display text-sm font-semibold text-amber-800 dark:text-amber-300">
          {t.shortcutLimitationTitle}
        </h2>
        <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-amber-900/80 dark:text-amber-200/80">
          {t.shortcutLimitationBody}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map((item) => (
          <div
            key={item.id}
            className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] p-4 sm:p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <h3 className="font-display text-base font-semibold text-[#101828] dark:text-[#F2F4F7]">
                {item.title}
              </h3>

              <div className="space-y-2 text-xs">
                <div>
                  <p className="text-[#667085] dark:text-[#7B8596] mb-1">
                    {lang === 'ru' ? 'Рабочий URL для PWA / Shortcuts' : 'Working HTTPS URL (PWA / Shortcuts)'}
                  </p>
                  <code className="block p-2.5 rounded-xl bg-[#F7F8FA] dark:bg-[#0B0D10] text-[#101828] dark:text-[#F2F4F7] break-all">
                    {item.pwaUrl}
                  </code>
                </div>
                <div>
                  <p className="text-[#667085] dark:text-[#7B8596] mb-1">
                    {lang === 'ru' ? 'Схема (для нативного IPA)' : 'Custom scheme (native wrapper reference)'}
                  </p>
                  <code className="block p-2.5 rounded-xl bg-[#F7F8FA] dark:bg-[#0B0D10] text-[#667085] dark:text-[#7B8596] break-all">
                    {item.nativeScheme}
                  </code>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy(item.id, item.pwaUrl)}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] hover:bg-[#E4E7EC] dark:hover:bg-[#222730] text-xs sm:text-sm font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {copiedId === item.id ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                {copiedId === item.id ? t.copied : t.copyUrl}
              </button>
              <button
                type="button"
                onClick={() => onRunShortcut(item.type, item.sample, item.action)}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#0EA5A4] hover:bg-[#0D9488] text-xs sm:text-sm font-medium text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Play className="h-3.5 w-3.5" />
                {t.runNow}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
