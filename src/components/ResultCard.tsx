import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  XCircle,
} from 'lucide-react';
import { COPY, STATUS_LABELS } from '../lib/i18n';
import { safeExternalHref } from '../hooks/usePWA';
import type { Language, PivotAction, ResultCardData, ResultStatus } from '../types/osint';

interface ResultCardProps {
  card: ResultCardData;
  lang: Language;
  onPivot: (pivot: PivotAction) => void;
}

function getStatusMeta(status: ResultStatus) {
  switch (status) {
    case 'ok':
    case 'found':
      return {
        color: 'text-emerald-600 dark:text-emerald-400',
        Icon: CheckCircle2,
      };
    case 'warning':
    case 'rate_limit':
    case 'no_key':
      return {
        color: 'text-amber-600 dark:text-amber-400',
        Icon: status === 'no_key' ? KeyRound : AlertTriangle,
      };
    case 'timeout':
      return {
        color: 'text-amber-600 dark:text-amber-400',
        Icon: Clock,
      };
    case 'error':
    case 'cors':
      return {
        color: 'text-rose-600 dark:text-rose-400',
        Icon: XCircle,
      };
    case 'link_only':
      return {
        color: 'text-teal-700 dark:text-teal-400',
        Icon: Link2,
      };
    default:
      return {
        color: 'text-[#667085] dark:text-[#7B8596]',
        Icon: Clock,
      };
  }
}

export function ResultCard({ card, lang, onPivot }: ResultCardProps) {
  const t = COPY[lang];
  const [expanded, setExpanded] = useState(
    card.status === 'ok' || card.status === 'found' || card.status === 'warning' || card.status === 'link_only'
  );
  const [showRaw, setShowRaw] = useState(false);
  const [copied, setCopied] = useState(false);

  const meta = getStatusMeta(card.status);
  const StatusIcon = meta.Icon;
  const originalHref = safeExternalHref(card.originalUrl);

  const handleCopyCard = async () => {
    const lines = [
      `${card.sourceName} — ${STATUS_LABELS[lang][card.status]}`,
      card.summary,
      ...(card.rows || []).map((r) => `${r.label}: ${r.value}`),
      `Source: ${card.originalUrl}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const hasBody = Boolean(
    (card.rows && card.rows.length > 0) ||
      (card.pivots && card.pivots.length > 0) ||
      (card.links && card.links.length > 0) ||
      card.raw
  );

  return (
    <article className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] transition-colors">
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-[15px] sm:text-base font-semibold text-[#101828] dark:text-[#F2F4F7] tracking-[-0.01em] truncate">
              {card.sourceName}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className={`inline-flex items-center gap-1 font-medium ${meta.color}`}>
                <StatusIcon className="h-3.5 w-3.5 shrink-0" />
                {STATUS_LABELS[lang][card.status]}
              </span>
              <span className="text-[#98A2B3] dark:text-[#475467]" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#667085] dark:text-[#7B8596]">
                {card.elapsedMs} ms
              </span>
              {card.tags && card.tags.length > 0 && (
                <>
                  <span className="text-[#98A2B3] dark:text-[#475467]" aria-hidden="true">·</span>
                  <span className="text-[#475467] dark:text-[#A6B0BF]">
                    {card.tags.slice(0, 4).join(' / ')}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCopyCard}
              title={t.copyReport}
              aria-label={t.copyReport}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#475467] dark:text-[#A6B0BF] hover:bg-[#F2F4F7] dark:hover:bg-[#191D24] transition-colors cursor-pointer"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
            </button>
            {hasBody && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-label={expanded ? t.hideDetails : t.details}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#475467] dark:text-[#A6B0BF] hover:bg-[#F2F4F7] dark:hover:bg-[#191D24] transition-colors cursor-pointer"
              >
                {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>

        <p className="mt-2.5 text-sm leading-relaxed text-[#475467] dark:text-[#A6B0BF]">
          {card.summary}
        </p>

        {expanded && hasBody && (
          <div className="mt-4 pt-3.5 border-t border-[#E4E7EC] dark:border-[#222730] space-y-4">
            {card.rows && card.rows.length > 0 && (
              <div className="overflow-x-auto">
                <dl className="divide-y divide-[#F2F4F7] dark:divide-[#1C212A]">
                  {card.rows.map((row, idx) => {
                    const rowHref = row.href ? safeExternalHref(row.href) : null;
                    return (
                      <div
                        key={`${row.label}-${idx}`}
                        className="py-2 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 sm:gap-4"
                      >
                        <dt className="text-xs font-medium text-[#667085] dark:text-[#7B8596] shrink-0 sm:w-40">
                          {row.label}
                        </dt>
                        <dd className="min-w-0 flex-1 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-[13px] text-[#101828] dark:text-[#F2F4F7] break-all">
                          {rowHref ? (
                            <a
                              href={rowHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`hover:underline text-teal-700 dark:text-teal-400 inline-flex items-center gap-1 ${row.mono ? 'font-mono' : ''}`}
                            >
                              <span className="break-all">{row.value}</span>
                              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                            </a>
                          ) : (
                            <span className={row.mono ? 'font-mono' : ''}>{row.value}</span>
                          )}
                          {row.pivot && (
                            <button
                              type="button"
                              onClick={() => onPivot(row.pivot!)}
                              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {row.pivot.label} →
                            </button>
                          )}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
            )}

            {card.pivots && card.pivots.length > 0 && (
              <div>
                <p className="text-xs font-medium text-[#667085] dark:text-[#7B8596] mb-2">
                  {t.pivotHint}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {card.pivots.slice(0, 24).map((pivot, i) => (
                    <button
                      key={`${pivot.type}-${pivot.value}-${i}`}
                      type="button"
                      onClick={() => onPivot(pivot)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#F2F4F7] dark:bg-[#191D24] hover:bg-[#0EA5A4]/15 text-xs font-mono text-[#101828] dark:text-[#F2F4F7] transition-colors cursor-pointer"
                    >
                      {pivot.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {card.links && card.links.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {card.links.map((link) => {
                  const safe = safeExternalHref(link.url);
                  if (!safe) return null;
                  return (
                    <a
                      key={link.url}
                      href={safe}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] hover:bg-[#0EA5A4]/15 text-xs sm:text-sm font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      {link.label}
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#667085] dark:text-[#7B8596]" />
                    </a>
                  );
                })}
              </div>
            )}

            {Boolean(card.raw) && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowRaw((v) => !v)}
                  className="text-xs font-medium text-[#667085] dark:text-[#7B8596] hover:text-[#101828] dark:hover:text-[#F2F4F7] cursor-pointer"
                >
                  {showRaw ? `${t.hideDetails}: ${t.rawJson}` : t.rawJson}
                </button>
                {showRaw && (
                  <pre className="mt-2 p-3 rounded-xl bg-[#F7F8FA] dark:bg-[#0B0D10] text-[11px] leading-relaxed font-mono text-[#475467] dark:text-[#A6B0BF] overflow-x-auto max-h-64">
                    {JSON.stringify(card.raw, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        <div className="mt-3.5 pt-3 border-t border-[#F2F4F7] dark:border-[#1C212A] flex items-center justify-between gap-2 text-xs">
          {originalHref ? (
            <a
              href={originalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
            >
              {t.openOriginal}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : (
            <span />
          )}
          <span className="font-mono tabular-nums text-[#667085] dark:text-[#7B8596]">
            {new Date(card.checkedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
        </div>
      </div>
    </article>
  );
}
