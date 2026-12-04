import { useEffect, useState, type ReactNode, type RefObject } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Copy,
  Crop,
  Dot,
  Download,
  Ellipsis,
  Eraser,
  Expand,
  FileImage,
  FileOutput,
  FileText,
  Focus,
  FolderSearch,
  Hand,
  Highlighter,
  Lasso,
  LayoutGrid,
  LayoutPanelLeft,
  Link2,
  Minus,
  MousePointer2,
  MoveUpRight,
  PanelLeft,
  PanelRight,
  PenLine,
  PenTool,
  Plus,
  Presentation,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  ShieldCheck,
  Slash,
  Square,
  SquareDashed,
  StickyNote,
  Strikethrough,
  Type,
  Underline,
  Undo2,
  UserRound,
  WandSparkles,
  X,
  Highlighter as Marker,
  BookOpen,
  Eraser as EraserIcon,
  FileX2,
} from "lucide-react";
import { setTool, toast, useApp, updateSetting } from "../../store/app";
import type { ToolId } from "../../lib/annotations/model";
import { setToolStyle, styleFor, TOOL_LABELS, usesHighlightPalette } from "../../lib/annotations/tools";
import type { ReaderMode } from "../../lib/readers";
import type { LayoutMode, SignatureRow } from "../../lib/types";
import { Divider, IconButton, Menu, cx, type MenuEntry } from "../ui/controls";

export const MODES: Array<{ id: ReaderMode; label: string; icon: ReactNode }> = [
  { id: "read", label: "Read", icon: <BookOpen size={15} /> },
  { id: "annotate", label: "Annotate", icon: <PenTool size={15} /> },
  { id: "fill", label: "Fill & Sign", icon: <PenLine size={15} /> },
  { id: "organize", label: "Organize", icon: <LayoutGrid size={15} /> },
  { id: "protect", label: "Protect", icon: <ShieldCheck size={15} /> },
  { id: "convert", label: "Convert", icon: <FileOutput size={15} /> },
];

const LAYOUTS: Array<{ id: LayoutMode; label: string }> = [
  { id: "continuous", label: "Continuous scrolling" },
  { id: "single", label: "Single page" },
  { id: "spread", label: "Two pages" },
  { id: "cover", label: "Two pages with cover" },
  { id: "horizontal", label: "Horizontal scrolling" },
];

const ZOOM_PRESETS = [
  { value: "auto", label: "Automatic" },
  { value: "page-width", label: "Fit width" },
  { value: "page-fit", label: "Fit page" },
  { value: "page-actual", label: "Actual size" },
];
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export interface MainToolbarProps {
  mode: ReaderMode;
  onMode: (m: ReaderMode) => void;
  page: number;
  pagesCount: number;
  pageInput: string;
  onPageInput: (v: string) => void;
  onPageSubmit: () => void;
  pageInputRef: RefObject<HTMLInputElement | null>;
  scale: number;
  preset: string | null;
  layout: LayoutMode;
  leftOpen: boolean;
  rightOpen: boolean;
  findOpen: boolean;
  canBack: boolean;
  canForward: boolean;
  dirty: boolean;
  progress: number;
  actions: {
    toggleLeft: () => void;
    toggleRight: () => void;
    back: () => void;
    forward: () => void;
    prev: () => void;
    next: () => void;
    zoomIn: () => void;
    zoomOut: () => void;
    setZoom: (v: string) => void;
    customZoom: () => void;
    setLayout: (l: LayoutMode) => void;
    rotate: (d: 90 | -90) => void;
    find: () => void;
    bookmark: () => void;
    save: () => void;
    saveAs: () => void;
    present: () => void;
    fullscreen: () => void;
    focusMode: () => void;
    copyPageLink: () => void;
    reveal: () => void;
    close: () => void;
  };
}

export function MainToolbar(p: MainToolbarProps) {
  const pageTone = useApp((s) => s.settings.pageTone);
  const zoomLabel = p.preset ? (ZOOM_PRESETS.find((z) => z.value === p.preset)?.label ?? `${Math.round(p.scale * 100)}%`) : `${Math.round(p.scale * 100)}%`;
  const a = p.actions;

  const zoomItems: MenuEntry[] = [
    ...ZOOM_PRESETS.map((z) => ({ label: z.label, checked: p.preset === z.value, onSelect: () => a.setZoom(z.value) })),
    "divider",
    ...ZOOM_STEPS.map((z) => ({ label: `${Math.round(z * 100)}%`, checked: !p.preset && Math.abs(p.scale - z) < 0.001, onSelect: () => a.setZoom(String(z)) })),
    "divider",
    { label: "Custom…", onSelect: a.customZoom },
  ];
  const viewItems: MenuEntry[] = [
    { heading: "Page layout" },
    ...LAYOUTS.map((l) => ({ label: l.label, checked: p.layout === l.id, onSelect: () => a.setLayout(l.id) })),
    "divider",
    { label: "Rotate view clockwise", icon: <RotateCw size={15} />, shortcut: "Ctrl+R", onSelect: () => a.rotate(90) },
    { label: "Rotate view counter-clockwise", icon: <RotateCcw size={15} />, shortcut: "Ctrl+Shift+R", onSelect: () => a.rotate(-90) },
    "divider",
    { heading: "Page colours" },
    { label: "Original", checked: pageTone === "original", onSelect: () => updateSetting("pageTone", "original") },
    { label: "Night (inverted)", checked: pageTone === "night", onSelect: () => updateSetting("pageTone", "night") },
    { label: "Sepia", checked: pageTone === "sepia", onSelect: () => updateSetting("pageTone", "sepia") },
  ];
  const moreItems: MenuEntry[] = [
    { label: "Save", icon: <Save size={15} />, shortcut: "Ctrl+S", disabled: !p.dirty, onSelect: a.save },
    { label: "Save as…", icon: <Download size={15} />, shortcut: "Ctrl+Shift+S", onSelect: a.saveAs },
    "divider",
    { label: "Presentation", icon: <Presentation size={15} />, shortcut: "F5", onSelect: a.present },
    { label: "Full screen", icon: <Expand size={15} />, shortcut: "F11", onSelect: a.fullscreen },
    { label: "Focus mode", icon: <Focus size={15} />, shortcut: "Ctrl+Shift+F", onSelect: a.focusMode },
    "divider",
    { label: "Copy link to this page", icon: <Link2 size={15} />, shortcut: "Ctrl+Shift+L", onSelect: a.copyPageLink },
    { label: "Show in folder", icon: <FolderSearch size={15} />, onSelect: a.reveal },
    "divider",
    { label: "Close document", icon: <X size={15} />, shortcut: "Ctrl+W", onSelect: a.close },
  ];

  return (
    <div
      role="toolbar"
      aria-label="Document toolbar"
      className="glass @container relative flex shrink-0 items-center gap-0.5 border-b border-border bg-surface px-2"
      style={{ height: "var(--toolbar-h)" }}
    >
      <IconButton label="Sidebar (F4)" active={p.leftOpen} onClick={a.toggleLeft}>
        <PanelLeft size={17} />
      </IconButton>
      <IconButton label="Back (Alt+Left)" disabled={!p.canBack} onClick={a.back} className="@max-[760px]:hidden">
        <ArrowLeft size={16} />
      </IconButton>
      <IconButton label="Forward (Alt+Right)" disabled={!p.canForward} onClick={a.forward} className="@max-[760px]:hidden">
        <ArrowRight size={16} />
      </IconButton>
      <Divider />
      <IconButton label="Previous page" disabled={p.page <= 1} onClick={a.prev}>
        <ChevronLeft size={17} />
      </IconButton>
      <form
        className="flex items-center gap-1.5 text-[12.5px] text-muted"
        onSubmit={(e) => {
          e.preventDefault();
          p.onPageSubmit();
        }}
      >
        <input
          ref={p.pageInputRef}
          value={p.pageInput}
          onChange={(e) => p.onPageInput(e.target.value.replace(/[^0-9]/g, ""))}
          onBlur={() => p.onPageInput(String(p.page))}
          aria-label="Page number"
          inputMode="numeric"
          className="h-7 w-11 rounded-md border border-border bg-bg/60 text-center text-[12.5px] text-text outline-none focus:border-accent"
        />
        <span className="whitespace-nowrap">/ {p.pagesCount || "—"}</span>
      </form>
      <IconButton label="Next page" disabled={p.page >= p.pagesCount} onClick={a.next}>
        <ChevronRight size={17} />
      </IconButton>
      <Divider />
      <IconButton label="Zoom out (Ctrl+-)" onClick={a.zoomOut} className="@max-[680px]:hidden">
        <Minus size={16} />
      </IconButton>
      <Menu
        items={zoomItems}
        trigger={(t) => (
          <button
            {...t}
            type="button"
            aria-label="Zoom level"
            className="inline-flex h-8 min-w-[84px] items-center justify-between gap-1 rounded-md px-2 text-[12.5px] text-text hover:bg-hover"
          >
            {zoomLabel}
            <ChevronDown size={13} className="text-subtle" />
          </button>
        )}
      />
      <IconButton label="Zoom in (Ctrl++)" onClick={a.zoomIn} className="@max-[680px]:hidden">
        <Plus size={16} />
      </IconButton>
      <Menu
        items={viewItems}
        trigger={(t) => (
          <IconButton label="View options" {...t}>
            {p.layout === "spread" || p.layout === "cover" ? <Columns2 size={16} /> : <LayoutPanelLeft size={16} />}
          </IconButton>
        )}
      />

      <div className="flex min-w-0 flex-1 justify-center px-2">
        <div role="tablist" aria-label="Mode" className="flex items-center gap-0.5 rounded-lg border border-border bg-bg/50 p-0.5">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={p.mode === m.id}
              title={m.label}
              onClick={() => p.onMode(m.id)}
              className={cx(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] transition-colors",
                p.mode === m.id ? "bg-accent text-accent-fg shadow-sm" : "text-muted hover:bg-hover hover:text-text",
              )}
            >
              {m.icon}
              <span className="@max-[1180px]:hidden">{m.label}</span>
            </button>
          ))}
        </div>
      </div>

      <IconButton label="Find (Ctrl+F)" active={p.findOpen} onClick={a.find}>
        <Search size={16} />
      </IconButton>
      <IconButton label="Bookmark this page (Ctrl+B)" onClick={a.bookmark} className="@max-[760px]:hidden">
        <BookmarkPlus size={16} />
      </IconButton>
      <IconButton label="Details panel" active={p.rightOpen} onClick={a.toggleRight}>
        <PanelRight size={16} />
      </IconButton>
      {p.dirty && (
        <button
          type="button"
          onClick={a.save}
          title="Save changes (Ctrl+S)"
          className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-md bg-accent px-2.5 text-[12px] font-medium text-accent-fg hover:brightness-110"
        >
          <Save size={14} />
          <span className="@max-[900px]:hidden">Save</span>
        </button>
      )}
      <Menu
        align="end"
        items={moreItems}
        trigger={(t) => (
          <IconButton label="More" {...t}>
            <Ellipsis size={17} />
          </IconButton>
        )}
      />
      <div className="absolute inset-x-0 bottom-0 h-[2px]" aria-hidden>
        <div className="h-full bg-accent/70 transition-[width] duration-300" style={{ width: `${p.progress * 100}%` }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- mode bars

function ToolButton({ tool, icon, shortcut }: { tool: ToolId; icon: ReactNode; shortcut?: string }) {
  const active = useApp((s) => s.tool === tool);
  return (
    <IconButton size="sm" label={`${TOOL_LABELS[tool]}${shortcut ? ` (${shortcut})` : ""}`} active={active} onClick={() => setTool(active && tool !== "select" ? "select" : tool)}>
      {icon}
    </IconButton>
  );
}

function SubBar({ children }: { children: ReactNode }) {
  return (
    <div className="glass @container flex h-10 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border bg-surface/80 px-2 [scrollbar-width:none]">
      {children}
    </div>
  );
}

const WIDTHS: Partial<Record<ToolId, number[]>> = {
  pen: [1.2, 2.2, 3.5, 6],
  highlighter: [8, 14, 22, 32],
  rect: [1, 2, 3.5, 6],
  ellipse: [1, 2, 3.5, 6],
  line: [1, 2, 3.5, 6],
  arrow: [1, 2, 3.5, 6],
  text: [9, 12, 16, 24],
};

/** Colour, size and opacity for the active tool. */
function ToolStyleControls() {
  const tool = useApp((s) => s.tool);
  useApp((s) => s.settings.toolStyles);
  const penColors = useApp((s) => s.settings.penColors);
  const highlightColors = useApp((s) => s.settings.highlightColors);
  if (tool === "select" || tool === "hand" || tool === "eraser" || tool === "lasso" || tool === "snip" || tool === "redact" || tool === "place") return null;
  const style = styleFor(tool);
  const palette = usesHighlightPalette(tool) ? highlightColors : tool === "note" ? ["#ffd43b", "#8ce99a", "#74c0fc", "#faa2c1", "#ffc078"] : penColors;
  const widths = WIDTHS[tool];
  return (
    <>
      <Divider />
      <div className="flex items-center gap-1 px-1">
        {palette.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Colour ${c}`}
            title={c}
            onClick={() => setToolStyle(tool, { color: c })}
            className={cx(
              "h-5 w-5 rounded-full border border-black/15 transition-transform hover:scale-110",
              style.color === c && "ring-2 ring-accent ring-offset-1 ring-offset-surface",
            )}
            style={{ background: c }}
          />
        ))}
        <label className="relative h-5 w-5 cursor-pointer overflow-hidden rounded-full border border-border-strong" title="Custom colour">
          <input type="color" value={style.color} onChange={(e) => setToolStyle(tool, { color: e.target.value })} className="absolute -inset-2 h-9 w-9 cursor-pointer opacity-0" aria-label="Custom colour" />
          <span className="block h-full w-full" style={{ background: "conic-gradient(#e36d6d,#e3a33b,#45b97c,#3fb6c9,#5b8cff,#a57cf2,#e36d6d)" }} />
        </label>
      </div>
      {widths && (
        <>
          <Divider />
          <div className="flex items-center gap-0.5" role="radiogroup" aria-label={tool === "text" ? "Font size" : "Thickness"}>
            {widths.map((w, i) => (
              <button
                key={w}
                type="button"
                role="radio"
                aria-checked={Math.abs(style.width - w) < 0.01}
                title={tool === "text" ? `${w} pt` : `Size ${i + 1}`}
                onClick={() => setToolStyle(tool, { width: w })}
                className={cx(
                  "flex h-7 w-7 items-center justify-center rounded-md hover:bg-hover",
                  Math.abs(style.width - w) < 0.01 && "bg-accent/15",
                )}
              >
                {tool === "text" ? (
                  <span className="text-[11px] font-medium text-text">{w}</span>
                ) : (
                  <span className="rounded-full bg-text" style={{ width: 3 + i * 3, height: 3 + i * 3 }} />
                )}
              </button>
            ))}
          </div>
        </>
      )}
      {(tool === "pen" || tool === "highlighter" || tool === "highlight" || tool === "rect" || tool === "ellipse") && (
        <label className="ml-1 flex items-center gap-1.5 text-[11.5px] text-muted" title="Opacity">
          <span className="@max-[900px]:hidden">Opacity</span>
          <input
            type="range"
            min={10}
            max={100}
            value={Math.round(style.opacity * 100)}
            onChange={(e) => setToolStyle(tool, { opacity: Number(e.target.value) / 100 })}
            className="w-20 accent-[var(--accent)]"
            aria-label="Opacity"
          />
        </label>
      )}
    </>
  );
}

export function AnnotateBar({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onExport,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onExport: (kind: "json" | "md" | "pdf") => void;
}) {
  const tool = useApp((s) => s.tool);
  const shapeTool: ToolId = tool === "ellipse" || tool === "line" || tool === "arrow" ? tool : "rect";
  const shapeIcon = { rect: <Square size={15} />, ellipse: <Circle size={15} />, line: <Slash size={15} />, arrow: <MoveUpRight size={15} /> }[shapeTool as "rect"];
  const shapeActive = tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow";
  return (
    <SubBar>
      <ToolButton tool="select" icon={<MousePointer2 size={15} />} shortcut="V" />
      <ToolButton tool="hand" icon={<Hand size={15} />} shortcut="H" />
      <Divider />
      <ToolButton tool="highlight" icon={<Highlighter size={15} />} shortcut="I" />
      <ToolButton tool="underline" icon={<Underline size={15} />} />
      <ToolButton tool="strike" icon={<Strikethrough size={15} />} />
      <Divider />
      <ToolButton tool="pen" icon={<PenLine size={15} />} shortcut="P" />
      <ToolButton tool="highlighter" icon={<Marker size={15} />} shortcut="M" />
      <ToolButton tool="eraser" icon={<Eraser size={15} />} shortcut="E" />
      <ToolButton tool="lasso" icon={<Lasso size={15} />} shortcut="L" />
      <div className="flex items-center">
        <IconButton size="sm" label={`${TOOL_LABELS[shapeTool]} (R)`} active={shapeActive} onClick={() => setTool(shapeActive ? "select" : shapeTool)}>
          {shapeIcon}
        </IconButton>
        <Menu
          items={(["rect", "ellipse", "line", "arrow"] as ToolId[]).map((t) => ({ label: TOOL_LABELS[t], checked: tool === t, onSelect: () => setTool(t) }))}
          trigger={(t) => (
            <button {...t} type="button" aria-label="Choose shape" className="flex h-7 w-4 items-center justify-center rounded text-subtle hover:bg-hover hover:text-text">
              <ChevronDown size={12} />
            </button>
          )}
        />
      </div>
      <ToolButton tool="text" icon={<Type size={15} />} shortcut="T" />
      <ToolButton tool="note" icon={<StickyNote size={15} />} shortcut="N" />
      <ToolButton tool="snip" icon={<Crop size={15} />} shortcut="C" />
      <ToolStyleControls />
      <div className="flex-1" />
      <IconButton size="sm" label="Undo (Ctrl+Z)" disabled={!canUndo} onClick={onUndo}>
        <Undo2 size={15} />
      </IconButton>
      <IconButton size="sm" label="Redo (Ctrl+Y)" disabled={!canRedo} onClick={onRedo}>
        <Redo2 size={15} />
      </IconButton>
      <Menu
        align="end"
        items={[
          { heading: "Export annotations" },
          { label: "Markdown (for Obsidian)…", onSelect: () => onExport("md") },
          { label: "JSON…", onSelect: () => onExport("json") },
          { label: "PDF with annotations flattened…", onSelect: () => onExport("pdf") },
        ]}
        trigger={(t) => (
          <IconButton size="sm" label="Export annotations" {...t}>
            <Download size={15} />
          </IconButton>
        )}
      />
    </SubBar>
  );
}

export function FillBar({
  formFields,
  signatures,
  onSignature,
  onNewSignature,
  onStamp,
  onText,
  onAutoFill,
  onResetForm,
}: {
  formFields: number;
  signatures: SignatureRow[];
  onSignature: (s: SignatureRow) => void;
  onNewSignature: () => void;
  onStamp: (kind: "check" | "cross" | "dot" | "date") => void;
  onText: (text: string) => void;
  onAutoFill: () => void;
  onResetForm: () => void;
}) {
  const profile = useApp((s) => s.settings.profile);
  const highlightFields = useApp((s) => s.settings.highlightFields);
  const profileItems: MenuEntry[] = [
    { heading: "Insert from your profile" },
    ...(
      [
        ["Full name", profile.fullName],
        ["Email", profile.email],
        ["Phone", profile.phone],
        ["Company", profile.company],
        ["Address", [profile.address, profile.city, profile.postalCode, profile.country].filter(Boolean).join(", ")],
      ] as Array<[string, string]>
    ).map(([label, value]) => ({ label: value ? `${label}: ${value}` : `${label} (not set)`, disabled: !value, onSelect: () => onText(value) })),
    "divider",
    { label: "Edit profile…", icon: <UserRound size={15} />, onSelect: () => useApp.setState({ settingsOpen: true, settingsSection: "fill" }) },
  ];
  return (
    <SubBar>
      <ToolButton tool="select" icon={<MousePointer2 size={15} />} shortcut="V" />
      <ToolButton tool="text" icon={<Type size={15} />} shortcut="T" />
      <Menu
        items={[
          { heading: "Signatures" },
          ...signatures.map((s) => ({ label: s.name, icon: <img src={s.data} alt="" className="h-4 w-8 object-contain" />, onSelect: () => onSignature(s) })),
          ...(signatures.length ? (["divider"] as MenuEntry[]) : []),
          { label: "Create signature…", icon: <Plus size={15} />, onSelect: onNewSignature },
        ]}
        trigger={(t) => (
          <button {...t} type="button" className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text hover:bg-hover">
            <PenLine size={15} /> Sign <ChevronDown size={12} className="text-subtle" />
          </button>
        )}
      />
      <Divider />
      <IconButton size="sm" label="Check mark" onClick={() => onStamp("check")}>
        <Check size={15} />
      </IconButton>
      <IconButton size="sm" label="Cross" onClick={() => onStamp("cross")}>
        <X size={15} />
      </IconButton>
      <IconButton size="sm" label="Dot" onClick={() => onStamp("dot")}>
        <Dot size={18} />
      </IconButton>
      <IconButton size="sm" label="Today's date" onClick={() => onStamp("date")}>
        <Calendar size={15} />
      </IconButton>
      <Menu
        items={profileItems}
        trigger={(t) => (
          <button {...t} type="button" className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text hover:bg-hover">
            <UserRound size={15} /> <span className="@max-[760px]:hidden">Profile</span> <ChevronDown size={12} className="text-subtle" />
          </button>
        )}
      />
      <ToolStyleControls />
      <div className="flex-1" />
      {formFields > 0 ? (
        <>
          <span className="mr-1 text-[12px] text-muted @max-[900px]:hidden">{formFields} fillable fields</span>
          <button type="button" onClick={onAutoFill} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text hover:bg-hover">
            <WandSparkles size={15} /> Auto-fill
          </button>
          <IconButton size="sm" label="Highlight fields" active={highlightFields} onClick={() => updateSetting("highlightFields", !highlightFields)}>
            <SquareDashed size={15} />
          </IconButton>
          <IconButton size="sm" label="Reset form" onClick={onResetForm}>
            <EraserIcon size={15} />
          </IconButton>
        </>
      ) : (
        <span className="text-[12px] text-subtle">No form fields — add text and signatures anywhere</span>
      )}
    </SubBar>
  );
}

export function ProtectBar({
  marks,
  onRedactSelection,
  onApply,
  onClearMarks,
  onStripMetadata,
}: {
  marks: number;
  onRedactSelection: () => void;
  onApply: () => void;
  onClearMarks: () => void;
  onStripMetadata: () => void;
}) {
  return (
    <SubBar>
      <ToolButton tool="select" icon={<MousePointer2 size={15} />} shortcut="V" />
      <ToolButton tool="redact" icon={<SquareDashed size={15} />} />
      <button type="button" onClick={onRedactSelection} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text hover:bg-hover">
        <Highlighter size={15} /> Redact selected text
      </button>
      <Divider />
      <button
        type="button"
        disabled={!marks}
        onClick={onApply}
        className="inline-flex h-7 items-center gap-1.5 rounded-md bg-danger px-2.5 text-[12.5px] font-medium text-white disabled:opacity-40"
      >
        <ShieldCheck size={15} /> Apply {marks || ""} redaction{marks === 1 ? "" : "s"}…
      </button>
      {marks > 0 && (
        <IconButton size="sm" label="Remove all redaction marks" onClick={onClearMarks}>
          <FileX2 size={15} />
        </IconButton>
      )}
      <Divider />
      <button type="button" onClick={onStripMetadata} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text hover:bg-hover">
        <FileText size={15} /> Remove hidden metadata…
      </button>
      <div className="flex-1" />
      <span className="text-[12px] text-subtle @max-[1000px]:hidden">Redaction saves a new copy; marked areas are permanently removed.</span>
    </SubBar>
  );
}

export function ConvertBar({
  onImages,
  onText,
  onExport,
  onCopyPage,
  onAppend,
}: {
  onImages: () => void;
  onText: () => void;
  onExport: (kind: "json" | "md" | "pdf") => void;
  onCopyPage: () => void;
  onAppend: () => void;
}) {
  const Btn = ({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) => (
    <button type="button" onClick={onClick} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text hover:bg-hover">
      {icon} {label}
    </button>
  );
  return (
    <SubBar>
      <Btn icon={<FileImage size={15} />} label="Pages to images…" onClick={onImages} />
      <Btn icon={<FileText size={15} />} label="Extract text…" onClick={onText} />
      <Btn icon={<Copy size={15} />} label="Copy page as image" onClick={onCopyPage} />
      <Divider />
      <Btn icon={<Download size={15} />} label="Flattened PDF…" onClick={() => onExport("pdf")} />
      <Btn icon={<FileOutput size={15} />} label="Annotations to Markdown…" onClick={() => onExport("md")} />
      <Divider />
      <Btn icon={<Plus size={15} />} label="Append PDFs or images…" onClick={onAppend} />
    </SubBar>
  );
}

/** Stamps rendered as small transparent PNGs so they print and export cleanly. */
export async function stampImage(kind: "check" | "cross" | "dot", color: string): Promise<string> {
  const paths = {
    check: `<path d="M8 26 L20 38 L42 12" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`,
    cross: `<path d="M12 12 L38 38 M38 12 L12 38" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"/>`,
    dot: `<circle cx="25" cy="25" r="10" fill="${color}"/>`,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 50 50">${paths[kind]}</svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 200;
  canvas.height = 200;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  return canvas.toDataURL("image/png");
}

export function useToolShortcutsHint() {
  const tool = useApp((s) => s.tool);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (tool !== "select" && !shown) {
      setShown(true);
      if (tool === "lasso") toast("Draw a loop around handwriting to select it. Drag to move, use the corners to resize.", "info");
    }
  }, [tool, shown]);
}
