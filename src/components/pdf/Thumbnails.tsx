import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { renderThumbnailUrl, RenderQueue, type PDFDocumentProxy } from "../../lib/pdf";
import { cx } from "../ui/controls";

const THUMB_WIDTH = 116;
const LABEL_HEIGHT = 26;
const GAP = 14;
const OVERSCAN = 4;
const MAX_CACHED = 240;

/**
 * Virtualised page thumbnails: only pages near the visible range are rendered,
 * at most two at a time, and far-away images are released.
 */
export function Thumbnails({
  doc,
  currentPage,
  rotation,
  onSelect,
  selected = [],
  onSelectPages,
  onContext,
}: {
  doc: PDFDocumentProxy;
  currentPage: number;
  rotation: number;
  onSelect: (page: number) => void;
  selected?: number[];
  onSelectPages?: (pages: number[]) => void;
  onContext?: (page: number, x: number, y: number) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1.3);
  const [range, setRange] = useState({ start: 0, end: 12 });
  const [, setVersion] = useState(0);
  const cache = useRef(new Map<number, string>());
  const requested = useRef(new Set<number>());
  const queue = useRef(new RenderQueue(2));
  const count = doc.numPages;

  // Page shape from page 1 (thumbnail slots share it; images keep their own ratio).
  useEffect(() => {
    let live = true;
    doc
      .getPage(1)
      .then((page) => {
        const vp = page.getViewport({ scale: 1, rotation: page.rotate + rotation });
        if (live) setAspect(vp.height / vp.width);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [doc, rotation]);

  // Results from an older document/rotation are discarded via this generation key.
  const generation = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Rotation invalidates every rendered image.
  useEffect(() => {
    const images = cache.current;
    const pending = requested.current;
    const q = queue.current;
    generation.current++;
    return () => {
      q.clear();
      images.forEach((url) => URL.revokeObjectURL(url));
      images.clear();
      pending.clear();
    };
  }, [doc, rotation]);

  const itemHeight = Math.round(THUMB_WIDTH * aspect) + LABEL_HEIGHT + GAP;

  const measure = () => {
    const el = scrollRef.current;
    if (!el) return;
    const start = Math.max(0, Math.floor(el.scrollTop / itemHeight) - OVERSCAN);
    const end = Math.min(count, Math.ceil((el.scrollTop + el.clientHeight) / itemHeight) + OVERSCAN);
    setRange((r) => (r.start === start && r.end === end ? r : { start, end }));
  };

  useLayoutEffect(() => {
    measure();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemHeight, count]);

  // Keep the current page in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = (currentPage - 1) * itemHeight;
    if (top < el.scrollTop || top + itemHeight > el.scrollTop + el.clientHeight) {
      el.scrollTo({ top: Math.max(0, top - el.clientHeight / 2 + itemHeight / 2) });
    }
  }, [currentPage, itemHeight]);

  // Render visible thumbnails; evict far ones.
  useEffect(() => {
    const gen = generation.current;
    for (let i = range.start; i < range.end; i++) {
      const page = i + 1;
      if (cache.current.has(page) || requested.current.has(page)) continue;
      requested.current.add(page);
      queue.current
        .run(() => renderThumbnailUrl(doc, page, THUMB_WIDTH, rotation))
        .then((url) => {
          if (!mounted.current || gen !== generation.current) {
            URL.revokeObjectURL(url);
            return;
          }
          cache.current.set(page, url);
          setVersion((v) => v + 1);
        })
        .catch(() => requested.current.delete(page));
    }
    if (cache.current.size > MAX_CACHED) {
      const mid = (range.start + range.end) / 2;
      const far = [...cache.current.keys()].sort((a, b) => Math.abs(b - mid) - Math.abs(a - mid));
      for (const page of far.slice(0, cache.current.size - MAX_CACHED)) {
        URL.revokeObjectURL(cache.current.get(page)!);
        cache.current.delete(page);
        requested.current.delete(page);
      }
    }
  }, [range, doc, rotation]);

  const items = [];
  for (let i = range.start; i < range.end; i++) {
    const page = i + 1;
    const url = cache.current.get(page);
    const active = page === currentPage;
    items.push(
      <button
        key={page}
        type="button"
        onClick={(e) => {
          if (onSelectPages && (e.ctrlKey || e.metaKey)) {
            onSelectPages(selected.includes(page) ? selected.filter((p) => p !== page) : [...selected, page]);
            return;
          }
          if (onSelectPages && e.shiftKey) {
            const anchorPage = selected[selected.length - 1] ?? currentPage;
            const [a, b] = anchorPage < page ? [anchorPage, page] : [page, anchorPage];
            onSelectPages(Array.from({ length: b - a + 1 }, (_, k) => a + k));
            return;
          }
          onSelectPages?.([]);
          onSelect(page);
        }}
        onContextMenu={(e) => {
          if (!onContext) return;
          e.preventDefault();
          if (onSelectPages && !selected.includes(page)) onSelectPages([page]);
          onContext(page, e.clientX, e.clientY);
        }}
        aria-label={`Page ${page}`}
        aria-current={active ? "page" : undefined}
        className="absolute left-0 right-0 flex flex-col items-center"
        style={{ top: i * itemHeight + GAP / 2, height: itemHeight - GAP }}
      >
        <div
          className={cx(
            "overflow-hidden rounded-[3px] bg-white transition-shadow",
            active || selected.includes(page)
              ? "ring-2 ring-accent ring-offset-2 ring-offset-surface"
              : "ring-1 ring-border hover:ring-border-strong",
            selected.includes(page) && "opacity-90",
          )}
          style={{ width: THUMB_WIDTH, height: itemHeight - GAP - LABEL_HEIGHT }}
        >
          {url && <img src={url} alt="" draggable={false} className="h-full w-full object-contain" />}
        </div>
        <span className={cx("mt-1.5 text-[11.5px]", active ? "font-semibold text-accent" : "text-muted")}>{page}</span>
      </button>,
    );
  }

  return (
    <div ref={scrollRef} onScroll={measure} className="h-full overflow-y-auto" role="list" aria-label="Page thumbnails">
      <div className="relative" style={{ height: count * itemHeight }}>
        {items}
      </div>
    </div>
  );
}
