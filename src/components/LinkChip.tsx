import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FileText } from "lucide-react";
import { fileLabel, parseLink, type LinkTarget } from "../lib/links";
import { targetImage } from "../lib/doccache";
import { openLink } from "../store/app";
import { openExternalLink } from "../lib/actions";

/** Live preview of a linked page or area, rendered on demand. */
export function TargetPreview({ target, width = 280 }: { target: LinkTarget; width?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    targetImage(target, width)
      .then((u) => live && setUrl(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [target.file, target.page, target.rect?.x, target.rect?.y, target.rect?.w, target.rect?.h, width]); // eslint-disable-line react-hooks/exhaustive-deps
  if (failed) return <div className="p-3 text-[12px] text-muted">The linked document could not be found.</div>;
  if (!url) return <div className="flex h-24 items-center justify-center text-[12px] text-subtle">Rendering…</div>;
  return <img src={url} alt="" draggable={false} className="block w-full bg-white" />;
}

export function LinkChip({ href, children }: { href: string; children?: ReactNode }) {
  const target = parseLink(href);
  const [hover, setHover] = useState<DOMRect | null>(null);
  const timer = useRef<number | undefined>(undefined);
  if (!target) return <span>{children ?? href}</span>;
  const label = children ?? `${fileLabel(target.file)}, p. ${target.page}`;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          openLink(target);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseEnter={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setHover(r), 350);
        }}
        onMouseLeave={() => {
          window.clearTimeout(timer.current);
          setHover(null);
        }}
        className="inline-flex max-w-full items-center gap-1 rounded-md bg-accent/12 px-1.5 py-px align-baseline text-[0.92em] text-accent hover:bg-accent/20"
        title={target.text ? `“${target.text}”` : undefined}
      >
        <FileText size={11} className="shrink-0" />
        <span className="truncate">{label}</span>
      </button>
      {hover &&
        createPortal(
          <div
            className="anim-pop pointer-events-none fixed z-[96] w-[300px] overflow-hidden rounded-lg border border-border bg-elevated shadow-[var(--shadow)]"
            style={{
              left: Math.min(hover.left, window.innerWidth - 310),
              top: hover.bottom + 8 + 260 > window.innerHeight ? Math.max(8, hover.top - 268) : hover.bottom + 8,
            }}
          >
            <div className="border-b border-border px-3 py-1.5 text-[11.5px] text-muted">
              {fileLabel(target.file)} · page {target.page}
            </div>
            <div className="max-h-[220px] overflow-hidden">
              <TargetPreview target={target} width={300} />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

// ---------------------------------------------------------------- minimal Markdown

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\[([^\]]+)\]\(([^)\s]+)\))|(veyra:\/\/open\?[^\s)\]]+)|(https?:\/\/[^\s)]+)|(\*\*([^*]+)\*\*)|(==([^=]+)==)|(~~([^~]+)~~)|(`([^`]+)`)|(\*([^*]+)\*)|(\[\[([^\]]+)\]\])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${keyBase}-${i++}`;
    if (m[1]) {
      const href = m[3];
      if (href.startsWith("veyra://")) out.push(<LinkChip key={k} href={href}>{m[2]}</LinkChip>);
      else
        out.push(
          <a
            key={k}
            href={href}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openExternalLink(href);
            }}
            className="text-accent underline underline-offset-2"
          >
            {m[2]}
          </a>,
        );
    } else if (m[4]) out.push(<LinkChip key={k} href={m[4]} />);
    else if (m[5])
      out.push(
        <a
          key={k}
          href={m[5]}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openExternalLink(m![5]);
          }}
          className="text-accent underline underline-offset-2"
        >
          {m[5]}
        </a>,
      );
    else if (m[6]) out.push(<strong key={k}>{m[7]}</strong>);
    else if (m[8]) out.push(<mark key={k} className="rounded-sm bg-[#ffe066]/70 px-0.5 text-inherit">{m[9]}</mark>);
    else if (m[10]) out.push(<s key={k}>{m[11]}</s>);
    else if (m[12]) out.push(<code key={k} className="rounded bg-black/10 px-1 font-mono text-[0.9em]">{m[13]}</code>);
    else if (m[14]) out.push(<em key={k}>{m[15]}</em>);
    else if (m[16]) out.push(<span key={k} className="text-accent">{m[17]}</span>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = (key: string) => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it, `${key}-${i}`)}</li>);
    blocks.push(list.ordered ? <ol key={key} className="ml-5 list-decimal">{items}</ol> : <ul key={key} className="ml-5 list-disc">{items}</ul>);
    list = null;
  };
  lines.forEach((line, idx) => {
    const key = `b${idx}`;
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = !!numbered;
      if (!list || list.ordered !== ordered) {
        flush(`${key}l`);
        list = { ordered, items: [] };
      }
      list.items.push((bullet ?? numbered)![1]);
      return;
    }
    flush(`${key}l`);
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const size = heading[1].length === 1 ? "text-[1.25em]" : heading[1].length === 2 ? "text-[1.12em]" : "text-[1.02em]";
      blocks.push(<div key={key} className={`${size} font-semibold`}>{inline(heading[2], key)}</div>);
    } else if (/^>\s?/.test(line)) {
      blocks.push(
        <blockquote key={key} className="border-l-2 border-current/30 pl-2 opacity-85">
          {inline(line.replace(/^>\s?/, ""), key)}
        </blockquote>,
      );
    } else if (!line.trim()) blocks.push(<div key={key} className="h-[0.6em]" />);
    else blocks.push(<p key={key}>{inline(line, key)}</p>);
  });
  flush("end");
  return <div className={className}>{blocks}</div>;
}
