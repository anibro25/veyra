import { useEffect, useRef, type CSSProperties } from "react";
import { ArrowLeftRight, Columns2, Link2, Link2Off, Rows2, X } from "lucide-react";
import { closeSplit, focusPane, setSplit, swapPanes, updateSetting, useApp } from "../store/app";
import { readerRegistry } from "../lib/readers";
import type { Tab } from "../lib/types";
import { Home } from "./Home";
import { PdfReader } from "./pdf/PdfReader";
import { CanvasView } from "./canvas/CanvasView";
import { CanvasDrawer } from "./canvas/CanvasDrawer";
import { IconButton, cx } from "./ui/controls";

function TabContent({ tab, visible, focused }: { tab: Tab; visible: boolean; focused: boolean }) {
  if (tab.kind === "canvas" && tab.canvasId) return <CanvasView canvasId={tab.canvasId} tabId={tab.id} />;
  return <PdfReader tab={tab} visible={visible} focused={focused} />;
}

/** Keeps the two panes scrolled together while sync is on. */
function useSyncScroll(primaryId: string | null, secondaryId: string | null, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !primaryId || !secondaryId) return;
    let a: HTMLElement | null = null;
    let b: HTMLElement | null = null;
    let lastA = 0;
    let lastB = 0;
    let guard = 0;
    const onA = () => {
      if (!a || !b) return;
      const delta = a.scrollTop - lastA;
      lastA = a.scrollTop;
      if (performance.now() < guard || !delta) return;
      guard = performance.now() + 40;
      b.scrollTop += delta;
      lastB = b.scrollTop;
    };
    const onB = () => {
      if (!a || !b) return;
      const delta = b.scrollTop - lastB;
      lastB = b.scrollTop;
      if (performance.now() < guard || !delta) return;
      guard = performance.now() + 40;
      a.scrollTop += delta;
      lastA = a.scrollTop;
    };
    const bind = () => {
      const na = readerRegistry.get(primaryId)?.scrollElement() ?? null;
      const nb = readerRegistry.get(secondaryId)?.scrollElement() ?? null;
      if (na === a && nb === b) return;
      a?.removeEventListener("scroll", onA);
      b?.removeEventListener("scroll", onB);
      a = na;
      b = nb;
      lastA = a?.scrollTop ?? 0;
      lastB = b?.scrollTop ?? 0;
      a?.addEventListener("scroll", onA, { passive: true });
      b?.addEventListener("scroll", onB, { passive: true });
    };
    bind();
    const timer = window.setInterval(bind, 800);
    return () => {
      window.clearInterval(timer);
      a?.removeEventListener("scroll", onA);
      b?.removeEventListener("scroll", onB);
    };
  }, [primaryId, secondaryId, enabled]);
}

export function Workspace() {
  const tabs = useApp((s) => s.tabs);
  const activeId = useApp((s) => s.activeId);
  const split = useApp((s) => s.split);
  const focusedPane = useApp((s) => s.focusedPane);
  const mounted = useApp((s) => s.mounted);
  const syncScroll = useApp((s) => s.settings.syncScroll);
  const hostRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const secondaryTab = split ? tabs.find((t) => t.id === split.secondaryId) : undefined;
  const primaryTab = tabs.find((t) => t.id === activeId);
  const syncable = !!split && primaryTab?.kind === "pdf" && secondaryTab?.kind === "pdf";
  useSyncScroll(split ? activeId : null, split?.secondaryId ?? null, syncable && syncScroll);

  const ratio = split?.ratio ?? 1;
  const row = split?.orientation !== "column";
  const gap = 6;
  const paneStyle = (pane: "primary" | "secondary"): CSSProperties => {
    if (!split) return { inset: 0 };
    const first = `calc(${ratio * 100}% - ${gap / 2}px)`;
    const second = `calc(${(1 - ratio) * 100}% - ${gap / 2}px)`;
    if (row) return pane === "primary" ? { left: 0, top: 0, bottom: 0, width: first } : { right: 0, top: 0, bottom: 0, width: second };
    return pane === "primary" ? { left: 0, right: 0, top: 0, height: first } : { left: 0, right: 0, bottom: 0, height: second };
  };

  const rendered = tabs.filter((t) => mounted.includes(t.id) || t.id === activeId || t.id === split?.secondaryId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={hostRef} className="relative min-h-0 flex-1">
        {activeId === null && <Home />}
        {rendered.map((t) => {
          const pane = t.id === activeId ? "primary" : split && t.id === split.secondaryId ? "secondary" : null;
          const focused = !!pane && (!split || focusedPane === pane);
          return (
            <div
              key={t.id}
              className={cx("absolute overflow-hidden", split && pane && "rounded-none", split && focused && "veyra-pane-focused")}
              style={pane ? paneStyle(pane) : { display: "none" }}
              onPointerDownCapture={() => pane && focusPane(pane)}
            >
              <TabContent tab={t} visible={!!pane} focused={focused} />
            </div>
          );
        })}
        {split && (
          <>
            <div
              role="separator"
              aria-label="Resize panes"
              className={cx("absolute z-30 bg-border/60 hover:bg-accent/40", row ? "top-0 h-full w-[6px] cursor-col-resize" : "left-0 h-[6px] w-full cursor-row-resize")}
              style={row ? { left: `calc(${ratio * 100}% - 3px)` } : { top: `calc(${ratio * 100}% - 3px)` }}
              onPointerDown={(e) => {
                dragging.current = true;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!dragging.current || !hostRef.current) return;
                const r = hostRef.current.getBoundingClientRect();
                const next = row ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
                setSplit({ ratio: Math.min(0.85, Math.max(0.15, next)) });
              }}
              onPointerUp={() => (dragging.current = false)}
            />
            <div
              className="glass absolute z-40 flex items-center gap-0.5 rounded-full border border-border bg-elevated/95 p-0.5 shadow-[var(--shadow)]"
              style={row ? { left: `calc(${ratio * 100}%)`, bottom: 14, transform: "translateX(-50%)" } : { top: `calc(${ratio * 100}%)`, right: 14, transform: "translateY(-50%)" }}
            >
              {syncable && (
                <IconButton size="sm" label={syncScroll ? "Unlock scrolling" : "Scroll both panes together"} active={syncScroll} onClick={() => updateSetting("syncScroll", !syncScroll)}>
                  {syncScroll ? <Link2 size={14} /> : <Link2Off size={14} />}
                </IconButton>
              )}
              <IconButton size="sm" label="Swap panes" onClick={swapPanes}>
                <ArrowLeftRight size={14} />
              </IconButton>
              <IconButton size="sm" label={row ? "Stack vertically" : "Side by side"} onClick={() => setSplit({ orientation: row ? "column" : "row" })}>
                {row ? <Rows2 size={14} /> : <Columns2 size={14} />}
              </IconButton>
              <IconButton size="sm" label="Close split view" onClick={closeSplit}>
                <X size={14} />
              </IconButton>
            </div>
          </>
        )}
      </div>
      <CanvasDrawer />
    </div>
  );
}
