import { Copy, FolderSearch, Lock, ShieldAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import type { DocInfo } from "../../lib/pdf";
import type { FileInfo } from "../../lib/backend";
import { baseName, formatBytes, formatDateTime } from "../../lib/format";
import { copyText, revealInExplorer } from "../../lib/actions";
import { Button, IconButton } from "../ui/controls";

export function InfoPanel({
  path,
  info,
  file,
  pagesCount,
  currentPage,
  onClose,
}: {
  path: string;
  info: DocInfo | null;
  file: FileInfo | null;
  pagesCount: number;
  currentPage: number;
  onClose: () => void;
}) {
  const progress = pagesCount ? Math.round((currentPage / pagesCount) * 100) : 0;
  return (
    <aside className="flex h-full w-[300px] shrink-0 flex-col border-l border-border bg-surface" aria-label="Document information">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border pl-4 pr-1.5">
        <h2 className="text-[12.5px] font-semibold">Document information</h2>
        <IconButton label="Close panel" size="sm" onClick={onClose}>
          <X size={15} />
        </IconButton>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4 text-[12.5px]" data-selectable>
        <Group title="Reading">
          <Row label="Page">
            {currentPage} of {pagesCount}
          </Row>
          <div className="mb-1 mt-2 h-1 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
          </div>
          <p className="text-[11.5px] text-subtle">{progress}% through the document</p>
        </Group>

        <Group title="File">
          <Row label="Name">{baseName(path)}</Row>
          <Row label="Size">{file ? formatBytes(file.size) : "—"}</Row>
          <Row label="Modified">{file?.modified ? formatDateTime(new Date(file.modified)) : "—"}</Row>
          <Row label="Location">
            <span className="break-all">{path}</span>
          </Row>
          <div className="mt-2 flex gap-2">
            <Button className="h-7 px-2 text-[12px]" icon={<FolderSearch size={13} />} onClick={() => revealInExplorer(path)}>
              Show in folder
            </Button>
            <Button className="h-7 px-2 text-[12px]" icon={<Copy size={13} />} onClick={() => copyText(path, "File path copied")}>
              Copy path
            </Button>
          </div>
        </Group>

        <Group title="Document">
          <Row label="Title">{info?.title ?? "—"}</Row>
          <Row label="Author">{info?.author ?? "—"}</Row>
          <Row label="Subject">{info?.subject ?? "—"}</Row>
          <Row label="Keywords">{info?.keywords ?? "—"}</Row>
          <Row label="Pages">{pagesCount}</Row>
          <Row label="Page size">{info?.pageSize ?? "—"}</Row>
          <Row label="Created">{formatDateTime(info?.created)}</Row>
          <Row label="Modified">{formatDateTime(info?.modified)}</Row>
          <Row label="Application">{info?.creator ?? "—"}</Row>
          <Row label="PDF producer">{info?.producer ?? "—"}</Row>
          <Row label="PDF version">{info?.version ?? "—"}</Row>
          <Row label="Fast web view">{info ? (info.linearized ? "Yes" : "No") : "—"}</Row>
        </Group>

        <Group title="Security">
          <Row label="Encryption">
            <span className="inline-flex items-center gap-1.5">
              {info?.encrypted && <Lock size={12} className="text-accent" />}
              {info ? (info.encrypted ? "Encrypted" : "Not encrypted") : "—"}
            </span>
          </Row>
          {info?.hasSignatures && (
            <div className="mt-2 flex gap-2 rounded-md border border-border bg-surface-2 p-2.5 text-[12px] leading-relaxed text-muted">
              <ShieldAlert size={15} className="mt-0.5 shrink-0 text-accent" />
              <span>
                This document contains signature fields. VEYRA does not verify digital signatures yet, so treat them as
                unverified.
              </span>
            </div>
          )}
        </Group>
      </div>
    </aside>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-subtle">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_1fr] gap-2 py-[3px]">
      <span className="text-muted">{label}</span>
      <span className="min-w-0 break-words text-text">{children}</span>
    </div>
  );
}
