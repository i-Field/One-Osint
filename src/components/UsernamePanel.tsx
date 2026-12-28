import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MinusCircle,
} from 'lucide-react';
import { COPY } from '../lib/i18n';
import { safeExternalHref } from '../hooks/usePWA';
import type { WmnMeta } from '../lib/modules';
import type { Language, UsernameHit } from '../types/osint';

interface UsernamePanelProps {
  username: string;
  lang: Language;
  hits: UsernameHit[];
  meta: WmnMeta | null;
  category: string;
  onCategoryChange: (cat: string) => void;
  totalInCategory: number;
  hasMore: boolean;
  isLoading: boolean;
  error: string | null;
  onLoadMore: () => void;
}

export function UsernamePanel({
  username,
  lang,
  hits,
  meta,
  category,
  onCategoryChange,
  totalInCategory,
  hasMore,
  isLoading,
  error,
  onLoadMore,
}: UsernamePanelProps) {
  const t = COPY[lang];
  const [foundOnly, setFoundOnly] = useState(false);

  const foundHits = hits.filter((h) => h.status === 'found');
  const blockedCount = hits.filter((h) => h.status === 'blocked').length;
  const notFoundCount = hits.filter((h) => h.status === 'not_found').length;

  const visibleHits = foundOnly
    ? foundHits
    : [...hits].sort((a, b) => {
        const rank = { found: 0, blocked: 1, unknown: 2, not_found: 3 };
        return rank[a.status] - rank[b.status];
      });

  const categories = meta
    ? Object.entries(meta.categories).sort((a, b) => b[1] - a[1])
    : [];

  return (
    <section className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-[#101828] dark:text-[#F2F4F7]">
            {t.wmnTitle}
          </h3>
          <p className="mt-0.5 text-xs text-[#667085] dark:text-[#7B8596] font-mono tabular-nums">
            {username} · {t.wmnChecked}: {hits.length}
            {totalInCategory ? ` / ${totalInCategory}` : ''} · {t.wmnFound}: {foundHits.length} · {t.wmnBlocked}: {blockedCount} · {t.wmnNotFound}: {notFoundCount}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label={t.wmnCategory}
            value={category}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="min-h-[42px] px-3 rounded-xl border border-[#E4E7EC] dark:border-[#222730] bg-[#F7F8FA] dark:bg-[#0B0D10] text-xs sm:text-sm text-[#101828] dark:text-[#F2F4F7] focus:outline-none focus:ring-2 focus:ring-[#0EA5A4]"
          >
            <option value="priority">{t.wmnPriority}</option>
            <option value="all">
              {t.wmnAll} {meta ? `(${meta.totalSites})` : ''}
            </option>
            {categories.map(([cat, count]) => (
              <option key={cat} value={cat}>
                {cat} ({count})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24]">
          <button
            type="button"
            onClick={() => setFoundOnly(false)}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              !foundOnly
                ? 'bg-white dark:bg-[#0B0D10] text-[#101828] dark:text-[#F2F4F7] shadow-sm'
                : 'text-[#475467] dark:text-[#A6B0BF]'
            }`}
          >
            {t.wmnShowAll} ({hits.length})
          </button>
          <button
            type="button"
            onClick={() => setFoundOnly(true)}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              foundOnly
                ? 'bg-white dark:bg-[#0B0D10] text-[#101828] dark:text-[#F2F4F7] shadow-sm'
                : 'text-[#475467] dark:text-[#A6B0BF]'
            }`}
          >
            {t.wmnShowFoundOnly} ({foundHits.length})
          </button>
        </div>

        <a
          href={`https://whatsmyname.app/?q=${encodeURIComponent(username)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
        >
          whatsmyname.app
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs sm:text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {visibleHits.length === 0 && !isLoading ? (
        <p className="py-6 text-center text-sm text-[#667085] dark:text-[#7B8596]">
          {t.wmnNoHitsYet}
        </p>
      ) : (
        <div className="divide-y divide-[#F2F4F7] dark:divide-[#1C212A]">
          {visibleHits.map((hit, idx) => {
            const href = safeExternalHref(hit.url);
            const isFound = hit.status === 'found';
            const isBlocked = hit.status === 'blocked';
            return (
              <div
                key={`${hit.name}-${idx}`}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex items-center gap-3">
                  {isFound ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  ) : isBlocked ? (
                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                  ) : (
                    <MinusCircle className="h-4 w-4 text-[#98A2B3] dark:text-[#475467] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#101828] dark:text-[#F2F4F7] truncate">
                      {hit.name}
                    </p>
                    <p className="text-xs text-[#667085] dark:text-[#7B8596] font-mono tabular-nums">
                      {hit.category} ·{' '}
                      {isFound
                        ? t.wmnFound
                        : isBlocked
                          ? t.wmnBlocked
                          : t.wmnNotFound}{' '}
                      · {hit.httpStatus > 0 ? `HTTP ${hit.httpStatus}` : 'timeout'} · {hit.elapsedMs} ms
                    </p>
                  </div>
                </div>

                {href && (
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                      isFound
                        ? 'bg-[#0EA5A4] text-white hover:bg-[#0D9488]'
                        : 'bg-[#F2F4F7] dark:bg-[#191D24] text-[#475467] dark:text-[#A6B0BF] hover:bg-[#E4E7EC] dark:hover:bg-[#222730]'
                    }`}
                  >
                    {lang === 'ru' ? 'Открыть' : 'Open'}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={isLoading}
          className="w-full min-h-[46px] rounded-xl border border-[#E4E7EC] dark:border-[#222730] bg-[#F7F8FA] dark:bg-[#0B0D10] hover:bg-[#F2F4F7] dark:hover:bg-[#191D24] text-sm font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
          {isLoading ? t.checking : `${t.wmnLoadMore} (${hits.length} / ${totalInCategory})`}
        </button>
      )}
    </section>
  );
}
