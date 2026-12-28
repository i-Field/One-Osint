import { useEffect, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import heroArtwork from '../assets/images/osint_editorial_hero_1798469066402.jpg';
import compassArtwork from '../assets/images/osint_compass_emblem_1798469067929.jpg';
import { COPY } from '../lib/i18n';
import { triggerFileDownload } from '../lib/storage';
import type { Language } from '../types/osint';

interface DeployKitViewProps {
  lang: Language;
}

const FILES = [
  { id: 'worker', name: 'worker.js', path: './worker.js', mime: 'text/javascript;charset=utf-8' },
  { id: 'manifest', name: 'manifest.webmanifest', path: './manifest.webmanifest', mime: 'application/manifest+json;charset=utf-8' },
  { id: 'sw', name: 'sw.js', path: './sw.js', mime: 'text/javascript;charset=utf-8' },
  { id: 'readme', name: 'README.md', path: './README.md', mime: 'text/markdown;charset=utf-8' },
] as const;

const ARTWORKS = [
  {
    id: 'hero',
    name: 'osint-editorial-hero.jpg',
    path: heroArtwork,
    ratio: 'aspect-video',
    title: { ru: 'Обложка для README (16:9)', en: 'README Cover Artwork (16:9)' },
    caption: {
      ru: 'Оптические линзы, координатные кольца и преломление света',
      en: 'Optical glass lenses, concentric coordinate arcs, and light refraction',
    },
  },
  {
    id: 'emblem',
    name: 'osint-compass-emblem.jpg',
    path: compassArtwork,
    ratio: 'aspect-square',
    title: { ru: 'Авторская эмблема (1:1)', en: 'Authorial Emblem (1:1)' },
    caption: {
      ru: 'Изометрическая призма-компас из обсидиана и титана',
      en: 'Isometric obsidian and brushed titanium compass prism',
    },
  },
] as const;

export function DeployKitView({ lang }: DeployKitViewProps) {
  const t = COPY[lang];
  const [activeId, setActiveId] = useState<string>('readme');
  const [contents, setContents] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeFile = FILES.find((f) => f.id === activeId) || FILES[0];

  useEffect(() => {
    if (contents[activeFile.id]) return;
    let cancelled = false;
    setLoading(true);
    fetch(activeFile.path)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((text) => {
        if (!cancelled) {
          setContents((prev) => ({ ...prev, [activeFile.id]: text }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setContents((prev) => ({
            ...prev,
            [activeFile.id]: '// Failed to load file preview. Use Download button directly.',
          }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFile.id, activeFile.path, contents]);

  const currentText = contents[activeFile.id] || '';

  const handleCopy = async () => {
    if (!currentText) return;
    try {
      await navigator.clipboard.writeText(currentText);
      setCopiedId(activeFile.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleDownload = async () => {
    let text = currentText;
    if (!text) {
      try {
        text = await fetch(activeFile.path).then((r) => r.text());
      } catch {
        return;
      }
    }
    triggerFileDownload(activeFile.name, text, activeFile.mime);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#101828] dark:text-[#F2F4F7]">
          {t.deployTitle}
        </h1>
        <p className="mt-2 text-sm sm:text-[15px] text-[#475467] dark:text-[#A6B0BF] max-w-2xl leading-relaxed">
          {t.deploySubtitle}
        </p>
      </div>

      {/* Authorial Illustrations Gallery */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
        <div className="md:col-span-2 rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] overflow-hidden flex flex-col">
          <div className="relative bg-[#0B0D10] aspect-video overflow-hidden">
            <img
              src={ARTWORKS[0].path}
              alt={ARTWORKS[0].title[lang]}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
          <div className="p-4 flex items-center justify-between gap-3 mt-auto">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-[#101828] dark:text-[#F2F4F7]">
                {ARTWORKS[0].title[lang]}
              </h2>
              <p className="text-xs text-[#667085] dark:text-[#7B8596] truncate">
                {ARTWORKS[0].caption[lang]}
              </p>
            </div>
            <a
              href={ARTWORKS[0].path}
              download={ARTWORKS[0].name}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] hover:bg-[#E4E7EC] dark:hover:bg-[#222730] text-xs font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              JPG
            </a>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] overflow-hidden flex flex-col">
          <div className="relative bg-[#13161B] flex-1 min-h-[200px] overflow-hidden">
            <img
              src={ARTWORKS[1].path}
              alt={ARTWORKS[1].title[lang]}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
          <div className="p-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-[#101828] dark:text-[#F2F4F7]">
                {ARTWORKS[1].title[lang]}
              </h2>
              <p className="text-xs text-[#667085] dark:text-[#7B8596] truncate">
                {ARTWORKS[1].caption[lang]}
              </p>
            </div>
            <a
              href={ARTWORKS[1].path}
              download={ARTWORKS[1].name}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] hover:bg-[#E4E7EC] dark:hover:bg-[#222730] text-xs font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              JPG
            </a>
          </div>
        </div>
      </section>

      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-[#F2F4F7] dark:bg-[#13161B] border border-[#E4E7EC] dark:border-[#222730] w-fit max-w-full overflow-x-auto no-scrollbar">
        {FILES.map((file) => (
          <button
            key={file.id}
            type="button"
            onClick={() => setActiveId(file.id)}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs sm:text-sm font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeId === file.id
                ? 'bg-white dark:bg-[#191D24] text-[#101828] dark:text-[#F2F4F7] shadow-sm font-medium'
                : 'text-[#475467] dark:text-[#A6B0BF] hover:text-[#101828] dark:hover:text-[#F2F4F7]'
            }`}
          >
            {file.name}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E7EC] dark:border-[#222730] flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs sm:text-sm font-medium text-[#101828] dark:text-[#F2F4F7]">
            {activeFile.name}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!currentText}
              className="min-h-[40px] px-3 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] hover:bg-[#E4E7EC] dark:hover:bg-[#222730] text-xs font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {copiedId === activeFile.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedId === activeFile.id ? t.copied : t.copyCode}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="min-h-[40px] px-3 rounded-xl bg-[#0EA5A4] hover:bg-[#0D9488] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {t.download}
            </button>
          </div>
        </div>
        <pre className="p-4 text-xs leading-relaxed font-mono text-[#344054] dark:text-[#C4CBD6] overflow-x-auto max-h-[58vh] bg-[#F7F8FA] dark:bg-[#0B0D10]">
          {loading && !currentText ? 'Loading…' : currentText}
        </pre>
      </div>
    </div>
  );
}
