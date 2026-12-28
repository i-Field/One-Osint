import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Trash2 } from 'lucide-react';
import { COPY } from '../lib/i18n';
import type { Language } from '../types/osint';

interface ImageInspectorProps {
  lang: Language;
}

interface LocalImageMeta {
  name: string;
  sizeBytes: number;
  mime: string;
  width: number;
  height: number;
  previewUrl: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImageInspector({ lang }: ImageInspectorProps) {
  const t = COPY[lang];
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [meta, setMeta] = useState<LocalImageMeta | null>(null);

  useEffect(() => {
    return () => {
      if (meta?.previewUrl) URL.revokeObjectURL(meta.previewUrl);
    };
  }, [meta]);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (meta?.previewUrl) URL.revokeObjectURL(meta.previewUrl);
    const previewUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setMeta({
        name: file.name,
        sizeBytes: file.size,
        mime: file.type || 'image/*',
        width: img.naturalWidth,
        height: img.naturalHeight,
        previewUrl,
      });
    };
    img.onerror = () => {
      setMeta({
        name: file.name,
        sizeBytes: file.size,
        mime: file.type || 'image/*',
        width: 0,
        height: 0,
        previewUrl,
      });
    };
    img.src = previewUrl;
  };

  return (
    <section className="rounded-2xl border border-[#E4E7EC] dark:border-[#222730] bg-white dark:bg-[#13161B] p-4 sm:p-5 space-y-3">
      <p className="text-xs sm:text-sm text-[#475467] dark:text-[#A6B0BF]">
        {t.imageLocalNote}
      </p>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="min-h-[44px] px-4 rounded-xl bg-[#F2F4F7] dark:bg-[#191D24] hover:bg-[#E4E7EC] dark:hover:bg-[#222730] text-sm font-medium text-[#101828] dark:text-[#F2F4F7] inline-flex items-center gap-2 transition-colors cursor-pointer"
        >
          <ImageIcon className="h-4 w-4" />
          {t.imagePickFile}
        </button>
        {meta && (
          <button
            type="button"
            onClick={() => {
              URL.revokeObjectURL(meta.previewUrl);
              setMeta(null);
              if (fileRef.current) fileRef.current.value = '';
            }}
            className="min-h-[44px] px-3 rounded-xl text-sm text-[#667085] dark:text-[#7B8596] hover:text-rose-500 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            {t.imageClearFile}
          </button>
        )}
      </div>

      {meta && (
        <div className="pt-2 flex flex-col sm:flex-row gap-4 items-start">
          <img
            src={meta.previewUrl}
            alt={meta.name}
            className="w-full sm:w-44 h-44 object-cover rounded-xl border border-[#E4E7EC] dark:border-[#222730]"
          />
          <dl className="flex-1 w-full divide-y divide-[#F2F4F7] dark:divide-[#1C212A] text-xs sm:text-sm">
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#667085] dark:text-[#7B8596]">{lang === 'ru' ? 'Файл' : 'File'}</dt>
              <dd className="font-mono text-[#101828] dark:text-[#F2F4F7] truncate">{meta.name}</dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#667085] dark:text-[#7B8596]">{t.imageDimensions}</dt>
              <dd className="font-mono tabular-nums text-[#101828] dark:text-[#F2F4F7]">
                {meta.width && meta.height ? `${meta.width} × ${meta.height} px` : '—'}
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#667085] dark:text-[#7B8596]">{t.imageType}</dt>
              <dd className="font-mono text-[#101828] dark:text-[#F2F4F7]">{meta.mime}</dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#667085] dark:text-[#7B8596]">{t.imageSize}</dt>
              <dd className="font-mono tabular-nums text-[#101828] dark:text-[#F2F4F7]">{formatBytes(meta.sizeBytes)}</dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}
