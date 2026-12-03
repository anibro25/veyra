import { useEffect, useState } from "react";
import { ChevronRight, ExternalLink, ListTree } from "lucide-react";
import type { PDFDocumentProxy } from "../../lib/pdf";
import { cx } from "../ui/controls";

export interface OutlineNode {
  title: string;
  dest: string | unknown[] | null;
  url: string | null;
  bold?: boolean;
  italic?: boolean;
  items: OutlineNode[];
}

export function Outline({
  doc,
  onNavigate,
  onExternal,
}: {
  doc: PDFDocumentProxy;
  onNavigate: (dest: string | unknown[]) => void;
  onExternal: (url: string) => void;
}) {
  const [outline, setOutline] = useState<OutlineNode[] | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    doc
      .getOutline()
      .then((o) => live && setOutline((o as unknown as OutlineNode[] | null) ?? null))
      .catch(() => live && setOutline(null));
    return () => {
      live = false;
    };
  }, [doc]);

  if (outline === undefined) return <p className="p-4 text-[12.5px] text-subtle">Loading outline…</p>;
  if (!outline || outline.length === 0)
    return (
      <div className="flex flex-col items-center px-6 py-10 text-center">
        <ListTree size={22} className="text-subtle" />
        <p className="mt-3 text-[12.5px] text-muted">This document has no outline.</p>
      </div>
    );

  return (
    <div className="h-full overflow-y-auto px-1.5 py-2" role="tree" aria-label="Document outline">
      {outline.map((node, i) => (
        <OutlineItem key={i} node={node} depth={0} onNavigate={onNavigate} onExternal={onExternal} />
      ))}
    </div>
  );
}

function OutlineItem({
  node,
  depth,
  onNavigate,
  onExternal,
}: {
  node: OutlineNode;
  depth: number;
  onNavigate: (dest: string | unknown[]) => void;
  onExternal: (url: string) => void;
}) {
  const [open, setOpen] = useState(depth === 0 && node.items.length <= 12);
  const hasChildren = node.items?.length > 0;
  return (
    <div role="treeitem" aria-expanded={hasChildren ? open : undefined}>
      <div className="group flex items-center rounded-md hover:bg-hover" style={{ paddingLeft: depth * 14 }}>
        <button
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
          onClick={() => setOpen((o) => !o)}
          className={cx("flex h-7 w-5 shrink-0 items-center justify-center text-subtle", !hasChildren && "invisible")}
          tabIndex={hasChildren ? 0 : -1}
        >
          <ChevronRight size={13} className={cx("transition-transform", open && "rotate-90")} />
        </button>
        <button
          type="button"
          onClick={() => {
            if (node.dest) onNavigate(node.dest);
            else if (node.url) onExternal(node.url);
          }}
          title={node.title}
          className={cx(
            "flex min-w-0 flex-1 items-center gap-1.5 py-1 pr-2 text-left text-[12.5px] leading-snug text-text",
            node.bold && "font-semibold",
            node.italic && "italic",
          )}
        >
          <span className="line-clamp-2">{node.title || "Untitled"}</span>
          {node.url && <ExternalLink size={11} className="shrink-0 text-subtle" />}
        </button>
      </div>
      {open &&
        hasChildren &&
        node.items.map((child, i) => (
          <OutlineItem key={i} node={child} depth={depth + 1} onNavigate={onNavigate} onExternal={onExternal} />
        ))}
    </div>
  );
}
