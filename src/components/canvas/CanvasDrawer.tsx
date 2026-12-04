import { useEffect, useRef, useState } from "react";
import { ChevronDown, ExternalLink, Plus, Shapes, X } from "lucide-react";
import { openCanvasTab, promptDialog, toggleDrawer, updateSetting, useApp } from "../../store/app";
import { createCanvas, targetCanvasId } from "../../lib/canvas";
import { IconButton, Menu, type MenuEntry } from "../ui/controls";
import { CanvasView } from "./CanvasView";

export async function newCanvasPrompt(): Promise<string | null> {
  const name = await promptDialog({ title: "New canvas", defaultValue: "Untitled canvas", confirmLabel: "Create" });
  if (name === null) return null;
  return createCanvas(name.trim() || "Untitled canvas");
}

/** Bottom drawer showing a canvas next to the documents being read. */
export function CanvasDrawer() {
  const open = useApp((s) => s.drawerOpen);
  const canvases = useApp((s) => s.canvases);
  const drawerCanvasId = useApp((s) => s.drawerCanvasId);
  const savedHeight = useApp((s) => s.settings.drawerHeight);
  const [height, setHeight] = useState(savedHeight);
  const drag = useRef<{ y: number; h: number } | null>(null);
  useEffect(() => setHeight(savedHeight), [savedHeight]);

  const current = canvases.find((c) => c.id === drawerCanvasId) ?? null;

  useEffect(() => {
    if (open && !current) {
      targetCanvasId().then((id) => useApp.setState({ drawerCanvasId: id }));
    }
  }, [open, current]);

  if (!open) return null;

  const items: MenuEntry[] = [
    { heading: "Canvases" },
    ...canvases.map((c) => ({ label: c.name, checked: c.id === drawerCanvasId, onSelect: () => useApp.setState({ drawerCanvasId: c.id }) })),
    "divider",
    {
      label: "New canvas…",
      icon: <Plus size={15} />,
      onSelect: async () => {
        const id = await newCanvasPrompt();
        if (id) useApp.setState({ drawerCanvasId: id });
      },
    },
  ];

  return (
    <div className="glass relative flex shrink-0 flex-col border-t border-border bg-surface" style={{ height }}>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize canvas drawer"
        className="absolute -top-[3px] left-0 z-20 h-1.5 w-full cursor-row-resize hover:bg-accent/30"
        onPointerDown={(e) => {
          drag.current = { y: e.clientY, h: height };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          setHeight(Math.min(window.innerHeight * 0.75, Math.max(160, drag.current.h - (e.clientY - drag.current.y))));
        }}
        onPointerUp={() => {
          if (!drag.current) return;
          drag.current = null;
          updateSetting("drawerHeight", Math.round(height));
        }}
      />
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        <Shapes size={14} className="ml-1 text-accent" />
        <span className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">Canvas</span>
        <Menu
          items={items}
          trigger={(t) => (
            <button {...t} type="button" className="ml-1 inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12.5px] font-medium text-text hover:bg-hover">
              {current?.name ?? "Loading…"} <ChevronDown size={12} className="text-subtle" />
            </button>
          )}
        />
        <div className="flex-1" />
        {current && (
          <IconButton size="sm" label="Open as tab" onClick={() => openCanvasTab(current.id, current.name)}>
            <ExternalLink size={14} />
          </IconButton>
        )}
        <IconButton size="sm" label="Close drawer" onClick={() => toggleDrawer(false)}>
          <X size={15} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1">{current && <CanvasView key={current.id} canvasId={current.id} compact />}</div>
    </div>
  );
}

