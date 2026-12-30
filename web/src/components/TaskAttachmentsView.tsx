import { useMemo, useState } from 'react';
import { ExternalLink, FileText, Film, Music, Paperclip, ZoomIn } from 'lucide-react';
import type { TaskAttachmentDTO } from '@doudou/shared';
import { PhotoLightbox } from '../parent/ReviewQueuePage';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface TaskAttachmentsViewProps {
  attachments?: TaskAttachmentDTO[];
  dark?: boolean;
  compact?: boolean;
}

export function TaskAttachmentsView({
  attachments,
  dark = false,
  compact = false,
}: TaskAttachmentsViewProps) {
  const [lightbox, setLightbox] = useState<{
    images: string[];
    initialIndex: number;
    alt: string;
  } | null>(null);

  const list = attachments ?? [];
  const imageItems = useMemo(() => list.filter((a) => a.kind === 'image'), [list]);
  const audioItems = useMemo(() => list.filter((a) => a.kind === 'audio'), [list]);
  const videoItems = useMemo(() => list.filter((a) => a.kind === 'video'), [list]);
  const docItems = useMemo(() => list.filter((a) => a.kind === 'document'), [list]);

  if (list.length === 0) {
    return null;
  }

  const imageUrls = imageItems.map((img) => img.url);
  const cardCls = dark
    ? 'border-white/15 bg-white/8 text-[#f6f1eb]'
    : 'border-line bg-cream/65 text-ink';
  const mutedCls = dark ? 'text-[#c7bfc4]' : 'text-ink-muted';

  return (
    <div className={compact ? 'mt-2 space-y-2' : 'mt-3 space-y-2.5'}>
      <div className={`flex items-center gap-1.5 text-xs font-medium ${mutedCls}`}>
        <Paperclip className="h-3.5 w-3.5" />
        <span>参考资料（{list.length}）</span>
      </div>

      {imageItems.length > 0 ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {imageItems.map((img, idx) => (
            <button
              key={img.id}
              type="button"
              aria-label={`放大查看 ${img.name}`}
              onClick={() =>
                setLightbox({
                  images: imageUrls,
                  initialIndex: idx,
                  alt: img.name,
                })
              }
              className={`group relative aspect-square overflow-hidden rounded-xl border ${cardCls}`}
            >
              <img src={img.url} alt={img.name} className="h-full w-full object-cover" />
              <span className="absolute right-1 bottom-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-ink/65 text-paper">
                <ZoomIn className="h-3.5 w-3.5" />
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {audioItems.map((audio) => (
        <div key={audio.id} className={`space-y-1.5 rounded-2xl border p-2.5 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              <Music className="h-3.5 w-3.5 shrink-0 text-lavender-deep" />
              <span className="truncate">{audio.name}</span>
            </span>
            {audio.sizeBytes > 0 ? (
              <span className={`shrink-0 text-[11px] tabular-nums ${mutedCls}`}>
                {formatBytes(audio.sizeBytes)}
              </span>
            ) : null}
          </div>
          <audio controls preload="metadata" src={audio.url} className="h-9 w-full" />
        </div>
      ))}

      {videoItems.map((video) => (
        <div key={video.id} className={`space-y-1.5 rounded-2xl border p-2.5 ${cardCls}`}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              <Film className="h-3.5 w-3.5 shrink-0 text-blush-deep" />
              <span className="truncate">{video.name}</span>
            </span>
            {video.sizeBytes > 0 ? (
              <span className={`shrink-0 text-[11px] tabular-nums ${mutedCls}`}>
                {formatBytes(video.sizeBytes)}
              </span>
            ) : null}
          </div>
          <video
            controls
            playsInline
            preload="metadata"
            src={video.url}
            className="max-h-56 w-full rounded-xl bg-black/80"
          />
        </div>
      ))}

      {docItems.map((doc) => (
        <a
          key={doc.id}
          href={doc.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`flex min-h-[44px] items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-xs transition hover:opacity-90 ${cardCls}`}
        >
          <span className="flex min-w-0 items-center gap-2 font-medium">
            <FileText className="h-4 w-4 shrink-0 text-mint-deep" />
            <span className="truncate">{doc.name}</span>
          </span>
          <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] ${mutedCls}`}>
            {doc.sizeBytes > 0 ? <span className="tabular-nums">{formatBytes(doc.sizeBytes)}</span> : null}
            <ExternalLink className="h-3.5 w-3.5" />
          </span>
        </a>
      ))}

      {lightbox ? (
        <PhotoLightbox
          images={lightbox.images}
          initialIndex={lightbox.initialIndex}
          alt={lightbox.alt}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </div>
  );
}
