import { useState } from 'react';
import { ArrowUpRight, Download, Trash2 } from 'lucide-react';
import { COPY, TYPE_LABELS } from '../lib/i18n';
import { formatRecordAsMarkdown, sanitizeFilename, triggerFileDownload } from '../lib/storage';
import type { InvestigationRecord, Language } from '../types/osint';

interface HistoryViewProps {
  lang: Language;
  history: InvestigationRecord[];
  onOpenRecord: (rec: InvestigationRecord) => void;
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
}

export function HistoryView({
  lang,
  history,
  onOpenRecord,
  onDeleteRecord,
  onClearAll,
}: HistoryViewProps) {
  const t = COPY[lang];
  const [confirmClear, setConfirmClear] = useState(false);

  const exportAllJson = () => {
    triggerFileDownload(
      `one-osint-history-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(history, null, 2),
      'application/json;charset=utf-8'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#101828] dark:text-[#F2F4F7]">
            {t.nav.history}
          </h1>
          <p className="mt-1 text-sm text-[#667085] dark:text-[#7B8596] font-mono tabular-nums">
            {history.length} {lang === 'ru' ? 'записей в localStorage' : 'local entries'}
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportAllJson}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] hover:bg-[#E4E7EC] dark:hover:bg-[#222730] text-xs sm:text-sm font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              {t.exportJson}
            </button>
            {confirmClear ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="min-h-[42px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs sm:text-sm font-medium text-white cursor-pointer"
                >
                  {t.confirmClear}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[42px] px-3 rounded-xl text-xs sm:text-sm text-[#475467] dark:text-[#A6B0BF] cursor-pointer"
                >
                  {t.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="min-h-[42px] px-3.5 rounded-xl border border-[#E4E7EC] dark:border-[#222730] hover:border-rose-500/40 text-xs sm:text-sm font-medium text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                {t.clearHistory}
              </button>
            )}
          </div>
        )}
      </div>

      {history.length === 0 ? (
        <div className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] p-10 text-center">
          <p className="font-display text-base font-semibold text-[#101828] dark:text-[#F2F4F7]">
            {t.historyEmpty}
          </p>
          <p className="mt-1.5 text-sm text-[#667085] dark:text-[#7B8596] max-w-md mx-auto">
            {t.historyEmptyHint}
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] divide-y divide-[#F2F4F7] dark:divide-[#1C212A]">
          {history.map((rec) => {
            const foundCount = rec.results.filter((r) => r.status === 'ok' || r.status === 'found').length;
            const wmnFound = rec.usernameHits?.filter((h) => h.status === 'found').length || 0;
            return (
              <div
                key={rec.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onOpenRecord(rec)}
                  className="text-left min-w-0 flex-1 group cursor-pointer"
                >
                  <p className="font-mono text-sm sm:text-[15px] font-medium text-[#101828] dark:text-[#F2F4F7] group-hover:text-teal-600 dark:group-hover:text-teal-400 truncate transition-colors">
                    {rec.value}
                  </p>
                  <p className="mt-0.5 text-xs text-[#667085] dark:text-[#7B8596] font-mono tabular-nums">
                    {TYPE_LABELS[lang][rec.type]} · {new Date(rec.createdAt).toLocaleString()} ·{' '}
                    {rec.type === 'username'
                      ? `${t.wmnFound}: ${wmnFound}`
                      : `${rec.results.length} ${lang === 'ru' ? 'источников' : 'sources'} (${foundCount} OK)`}
                  </p>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownload(
                        `osint-${sanitizeFilename(rec.value)}.md`,
                        formatRecordAsMarkdown(rec),
                        'text/markdown;charset=utf-8'
                      )
                    }
                    className="min-h-[40px] px-3 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] text-xs font-medium text-[#101828] dark:text-[#F2F4F7] hover:bg-[#E4E7EC] dark:hover:bg-[#222730] cursor-pointer"
                  >
                    MD
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenRecord(rec)}
                    className="min-h-[40px] px-3 rounded-xl bg-[#0EA5A4]/12 text-xs font-medium text-teal-700 dark:text-teal-400 inline-flex items-center gap-1 hover:bg-[#0EA5A4]/20 cursor-pointer"
                  >
                    {t.openAgain}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRecord(rec.id)}
                    aria-label={t.deleteItem}
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#667085] dark:text-[#7B8596] hover:text-rose-500 hover:bg-[#F2F4F7] dark:hover:bg-[#191D24] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
