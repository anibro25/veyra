import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { getStroke } from "perfect-freehand";
import { open, save } from "@tauri-apps/plugin-dialog";
import { ArrowDown, ArrowUp, FileText, ImagePlus, Trash2, Upload, X } from "lucide-react";
import { backend, errorMessage } from "../lib/backend";
import { baseName, extension, stripExtension } from "../lib/format";
import { imagesToPdf, mergePdfs, normalizeImage, type PageSizeOption } from "../lib/pdfops";
import { uid, type SignatureRow } from "../lib/types";
import { openPaths, toast, useApp } from "../store/app";
import { Button, IconButton, Segmented, cx } from "./ui/controls";

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = 520,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  return (
    <div className="anim-fade fixed inset-0 z-[78] flex items-center justify-center bg-black/40 p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        className="anim-pop flex max-h-[88vh] w-full flex-col overflow-hidden rounded-xl border border-border bg-elevated shadow-[var(--shadow)]"
        style={{ maxWidth: width }}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-border pl-5 pr-2">
          <h2 className="font-display text-[14.5px] font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- signatures

const SCRIPT_FONTS = ["Segoe Script", "Brush Script MT", "Lucida Handwriting", "Ink Free", "cursive"];

function trimCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = src.getContext("2d")!;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height).data;
  let x1 = width;
  let y1 = height;
  let x2 = 0;
  let y2 = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 8) {
        x1 = Math.min(x1, x);
        y1 = Math.min(y1, y);
        x2 = Math.max(x2, x);
        y2 = Math.max(y2, y);
      }
  if (x2 <= x1 || y2 <= y1) return src;
  const pad = 8;
  const out = document.createElement("canvas");
  out.width = x2 - x1 + pad * 2;
  out.height = y2 - y1 + pad * 2;
  out.getContext("2d")!.drawImage(src, x1 - pad, y1 - pad, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

export function SignatureDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (s: SignatureRow) => void }) {
  const [tab, setTab] = useState<"draw" | "type" | "upload">("draw");
  const [name, setName] = useState("My signature");
  const [typed, setTyped] = useState(useApp.getState().settings.profile.fullName);
  const [font, setFont] = useState(SCRIPT_FONTS[0]);
  const [color, setColor] = useState("#1b2a6b");
  const [strokes, setStrokes] = useState<number[][][]>([]);
  const [upload, setUpload] = useState<string | null>(null);
  const [removeWhite, setRemoveWhite] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef<number[][] | null>(null);

  // Draw pad
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || tab !== "draw") return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = color;
    for (const s of [...strokes, ...(current.current ? [current.current] : [])]) {
      const outline = getStroke(s, { size: 5, thinning: 0.6, smoothing: 0.6, streamline: 0.5, simulatePressure: !s.some((p) => p[2] !== 0.5) });
      if (outline.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(outline[0][0], outline[0][1]);
      for (const [x, y] of outline.slice(1)) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    }
  });

  const pointFrom = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const sx = e.currentTarget.width / r.width;
    return [(e.clientX - r.left) * sx, (e.clientY - r.top) * sx, e.pointerType === "pen" ? e.pressure : 0.5];
  };

  const build = async (): Promise<string | null> => {
    if (tab === "draw") {
      const c = canvasRef.current;
      if (!c || !strokes.length) return null;
      return trimCanvas(c).toDataURL("image/png");
    }
    if (tab === "type") {
      if (!typed.trim()) return null;
      const c = document.createElement("canvas");
      c.width = 1200;
      c.height = 300;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = color;
      ctx.font = `110px "${font}", cursive`;
      ctx.textBaseline = "middle";
      ctx.fillText(typed.trim(), 30, 150);
      return trimCanvas(c).toDataURL("image/png");
    }
    if (!upload) return null;
    const img = new Image();
    img.src = upload;
    await img.decode();
    const scale = Math.min(1, 1200 / img.width);
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    if (removeWhite) {
      const d = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) {
        const lum = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3;
        if (lum > 200) d.data[i + 3] = Math.max(0, 255 - (lum - 200) * 4.6);
      }
      ctx.putImageData(d, 0, 0);
    }
    return trimCanvas(c).toDataURL("image/png");
  };

  const create = async () => {
    try {
      const data = await build();
      if (!data) {
        toast("Add a signature first.", "error");
        return;
      }
      const row: SignatureRow = { id: uid("s"), name: name.trim() || "Signature", data, created: Date.now() };
      await backend.addSignature(row.id, row.name, row.data);
      onCreated(row);
      onClose();
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  return (
    <Modal
      title="Create signature"
      onClose={onClose}
      width={600}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={create}>
            Save signature
          </Button>
        </>
      }
    >
      <div className="flex items-center justify-between gap-3">
        <Segmented
          label="Signature type"
          value={tab}
          onChange={setTab}
          options={[
            { value: "draw", label: "Draw" },
            { value: "type", label: "Type" },
            { value: "upload", label: "Image" },
          ]}
        />
        <div className="flex items-center gap-1.5">
          {["#1b2a6b", "#1f2430", "#0b57d0", "#b3261e"].map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Ink ${c}`}
              onClick={() => setColor(c)}
              className={cx("h-5 w-5 rounded-full", color === c && "ring-2 ring-accent ring-offset-2 ring-offset-elevated")}
              style={{ background: c }}
            />
          ))}
        </div>
      </div>
      <div className="mt-4 overflow-hidden rounded-lg border border-border bg-white">
        {tab === "draw" && (
          <canvas
            ref={canvasRef}
            width={1100}
            height={340}
            className="block h-[170px] w-full touch-none"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              current.current = [pointFrom(e)];
              setStrokes((s) => [...s]);
            }}
            onPointerMove={(e) => {
              if (!current.current) return;
              current.current.push(pointFrom(e));
              setStrokes((s) => [...s]);
            }}
            onPointerUp={() => {
              const done = current.current;
              current.current = null;
              if (done) setStrokes((s) => [...s, done]);
            }}
          />
        )}
        {tab === "type" && (
          <div className="flex h-[170px] flex-col justify-center gap-3 p-4">
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Your name"
              className="w-full bg-transparent text-center text-[46px] outline-none"
              style={{ fontFamily: `"${font}", cursive`, color }}
            />
          </div>
        )}
        {tab === "upload" && (
          <div className="flex h-[170px] items-center justify-center">
            {upload ? (
              <img src={upload} alt="Signature preview" className="max-h-[150px] max-w-full object-contain" />
            ) : (
              <Button
                icon={<Upload size={15} />}
                onClick={async () => {
                  const picked = await open({ multiple: false, filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }] });
                  if (!picked || Array.isArray(picked)) return;
                  const bytes = new Uint8Array(await backend.readFile(picked));
                  const type = extension(picked) === "png" ? "image/png" : "image/jpeg";
                  setUpload(URL.createObjectURL(new Blob([bytes], { type })));
                }}
              >
                Choose an image of your signature
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between text-[12px] text-muted">
        {tab === "draw" && (
          <>
            <span>Sign with a mouse, touchpad or pen.</span>
            <button type="button" onClick={() => setStrokes([])} className="text-accent hover:underline">
              Clear
            </button>
          </>
        )}
        {tab === "type" && (
          <select value={font} onChange={(e) => setFont(e.target.value)} className="h-8 rounded-md border border-border bg-surface px-2 text-text" aria-label="Font">
            {SCRIPT_FONTS.map((f) => (
              <option key={f} value={f}>
                {f === "cursive" ? "System handwriting" : f}
              </option>
            ))}
          </select>
        )}
        {tab === "upload" && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={removeWhite} onChange={(e) => setRemoveWhite(e.target.checked)} /> Make white background transparent
          </label>
        )}
      </div>
      <label className="mt-4 flex flex-col gap-1.5 text-[12.5px] text-muted">
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} className="h-8 rounded-md border border-border bg-surface px-2.5 text-[13px] text-text outline-none focus:border-accent" />
      </label>
      <p className="mt-3 text-[11.5px] leading-relaxed text-subtle">
        Signatures are stored only on this computer. This is an image signature, not a cryptographic digital signature.
      </p>
    </Modal>
  );
}

// ---------------------------------------------------------------- merge & images

function FileList({ files, setFiles }: { files: string[]; setFiles: (f: string[]) => void }) {
  return (
    <div className="max-h-[300px] overflow-y-auto rounded-lg border border-border">
      {files.map((f, i) => (
        <div key={f + i} className="flex items-center gap-2 border-b border-border px-3 py-2 text-[13px] last:border-b-0">
          <FileText size={14} className="shrink-0 text-subtle" />
          <span className="min-w-0 flex-1 truncate" title={f}>
            {baseName(f)}
          </span>
          <IconButton size="sm" label="Move up" disabled={i === 0} onClick={() => setFiles(swap(files, i, i - 1))}>
            <ArrowUp size={14} />
          </IconButton>
          <IconButton size="sm" label="Move down" disabled={i === files.length - 1} onClick={() => setFiles(swap(files, i, i + 1))}>
            <ArrowDown size={14} />
          </IconButton>
          <IconButton size="sm" label="Remove" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
            <Trash2 size={14} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

function swap<T>(list: T[], a: number, b: number): T[] {
  const out = [...list];
  [out[a], out[b]] = [out[b], out[a]];
  return out;
}

export function MergeDialog({ onClose, initial = [] }: { onClose: () => void; initial?: string[] }) {
  const [files, setFiles] = useState<string[]>(initial);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const picked = await open({ multiple: true, filters: [{ name: "PDF documents", extensions: ["pdf"] }] });
    if (picked) setFiles([...files, ...(Array.isArray(picked) ? picked : [picked])]);
  };
  useEffect(() => {
    if (!initial.length) void add();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const run = async () => {
    const dest = await save({
      title: "Save merged PDF",
      defaultPath: files[0] ? `${stripExtension(baseName(files[0]))} (merged).pdf` : "Merged.pdf",
      filters: [{ name: "PDF document", extensions: ["pdf"] }],
    });
    if (!dest) return;
    setBusy(true);
    try {
      const all = await Promise.all(files.map(async (f) => new Uint8Array(await backend.readFile(f))));
      await backend.writeFile(dest, await mergePdfs(all));
      toast(`Merged ${files.length} documents`, "success");
      onClose();
      openPaths([dest]);
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Merge PDFs"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={add} icon={<FileText size={15} />}>
            Add files…
          </Button>
          <Button variant="primary" disabled={files.length < 2 || busy} onClick={run}>
            {busy ? "Merging…" : `Merge ${files.length || ""} files`}
          </Button>
        </>
      }
    >
      {files.length ? <FileList files={files} setFiles={setFiles} /> : <p className="text-[13px] text-muted">Add two or more PDF files. They are combined in this order.</p>}
      <p className="mt-3 text-[12px] text-subtle">The originals are not changed. Encrypted PDFs can't be merged.</p>
    </Modal>
  );
}

const IMAGE_EXTS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];

export function ImagesToPdfDialog({ onClose, initial = [] }: { onClose: () => void; initial?: string[] }) {
  const [files, setFiles] = useState<string[]>(initial);
  const [size, setSize] = useState<PageSizeOption>("a4");
  const [combine, setCombine] = useState<"one" | "each">("one");
  const [margin, setMargin] = useState(18);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const picked = await open({ multiple: true, filters: [{ name: "Images", extensions: IMAGE_EXTS }] });
    if (picked) setFiles([...files, ...(Array.isArray(picked) ? picked : [picked])]);
  };
  useEffect(() => {
    if (!initial.length) void add();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const run = async () => {
    setBusy(true);
    try {
      const images = [];
      for (const f of files) images.push(await normalizeImage(new Uint8Array(await backend.readFile(f)), baseName(f)));
      if (combine === "one") {
        const dest = await save({ title: "Save PDF", defaultPath: `${stripExtension(baseName(files[0]))}.pdf`, filters: [{ name: "PDF document", extensions: ["pdf"] }] });
        if (!dest) return;
        await backend.writeFile(dest, await imagesToPdf(images, size, margin));
        onClose();
        openPaths([dest]);
      } else {
        const folder = await open({ directory: true, title: "Choose a folder for the PDFs" });
        if (!folder || Array.isArray(folder)) return;
        for (let i = 0; i < files.length; i++) {
          const sep = folder.includes("\\") ? "\\" : "/";
          await backend.writeFile(`${folder}${sep}${stripExtension(baseName(files[i]))}.pdf`, await imagesToPdf([images[i]], size, margin));
        }
        toast(`Created ${files.length} PDFs`, "success");
        onClose();
      }
    } catch (e) {
      toast(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Images to PDF"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={add} icon={<ImagePlus size={15} />}>
            Add images…
          </Button>
          <Button variant="primary" disabled={!files.length || busy} onClick={run}>
            {busy ? "Converting…" : "Create PDF"}
          </Button>
        </>
      }
    >
      {files.length ? <FileList files={files} setFiles={setFiles} /> : <p className="text-[13px] text-muted">Add JPG, PNG, WebP, GIF or BMP images.</p>}
      <div className="mt-4 grid grid-cols-[110px_1fr] items-center gap-3 text-[13px]">
        <span className="text-muted">Page size</span>
        <Segmented
          label="Page size"
          value={size}
          onChange={setSize}
          options={[
            { value: "a4", label: "A4" },
            { value: "letter", label: "Letter" },
            { value: "fit", label: "Fit image" },
          ]}
        />
        <span className="text-muted">Output</span>
        <Segmented
          label="Output"
          value={combine}
          onChange={setCombine}
          options={[
            { value: "one", label: "One PDF" },
            { value: "each", label: "One PDF per image" },
          ]}
        />
        <span className="text-muted">Margin</span>
        <Segmented
          label="Margin"
          value={String(margin)}
          onChange={(v) => setMargin(Number(v))}
          options={[
            { value: "0", label: "None" },
            { value: "18", label: "Small" },
            { value: "36", label: "Large" },
          ]}
        />
      </div>
    </Modal>
  );
}

export function GlobalToolDialogs() {
  const which = useApp((s) => s.toolDialog);
  const close = () => useApp.setState({ toolDialog: null });
  if (which === "merge") return <MergeDialog onClose={close} />;
  if (which === "images") return <ImagesToPdfDialog onClose={close} />;
  return null;
}

export { IMAGE_EXTS };
