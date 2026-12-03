import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, Database, FolderSearch, Info, Keyboard, Monitor, Moon, Palette, Shield, Sun, X } from "lucide-react";
import { backend, errorMessage } from "../lib/backend";
import { backupLibrary, copyText, revealInExplorer } from "../lib/actions";
import { clearHistory, confirmDialog, resetSettings, toast, updateSetting, useApp } from "../store/app";
import type { LayoutMode, PageTone, Settings as SettingsT } from "../lib/types";
import { Button, IconButton, Kbd, Segmented, Toggle, cx } from "./ui/controls";

type Section = "appearance" | "reader" | "library" | "privacy" | "keyboard" | "about";

const SECTIONS: Array<{ id: Section; label: string; icon: ReactNode }> = [
  { id: "appearance", label: "Appearance", icon: <Palette size={16} /> },
  { id: "reader", label: "Reader", icon: <BookOpen size={16} /> },
  { id: "library", label: "Documents & library", icon: <Database size={16} /> },
  { id: "privacy", label: "Privacy", icon: <Shield size={16} /> },
  { id: "keyboard", label: "Keyboard", icon: <Keyboard size={16} /> },
  { id: "about", label: "About", icon: <Info size={16} /> },
];

const ACCENTS = ["#5b8cff", "#3fb6c9", "#45b97c", "#e3a33b", "#e36d6d", "#a57cf2", "#8a94a8"];

export function SettingsDialog() {
  const open = useApp((s) => s.settingsOpen);
  if (!open) return null;
  return <SettingsPanel />;
}

function SettingsPanel() {
  const [section, setSection] = useState<Section>("appearance");
  const close = () => useApp.setState({ settingsOpen: false });

  return (
    <div className="anim-fade fixed inset-0 z-[75] flex items-center justify-center bg-black/35 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
        className="anim-pop flex h-[min(640px,88vh)] w-full max-w-[860px] overflow-hidden rounded-xl border border-border bg-elevated shadow-[var(--shadow)]"
      >
        <nav className="flex w-[210px] shrink-0 flex-col gap-0.5 border-r border-border bg-surface p-2" aria-label="Settings sections">
          <h2 className="px-2.5 pb-3 pt-2 font-display text-[15px] font-semibold">Settings</h2>
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              autoFocus={s.id === "appearance"}
              aria-current={section === s.id ? "page" : undefined}
              onClick={() => setSection(s.id)}
              className={cx(
                "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] transition-colors",
                section === s.id ? "bg-hover font-medium text-text" : "text-muted hover:bg-hover hover:text-text",
              )}
            >
              <span className={section === s.id ? "text-accent" : ""}>{s.icon}</span>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-border pl-6 pr-2">
            <h3 className="text-[14px] font-semibold">{SECTIONS.find((s) => s.id === section)?.label}</h3>
            <IconButton label="Close settings (Esc)" onClick={close}>
              <X size={16} />
            </IconButton>
          </div>
          <div className="flex-1 overflow-y-auto px-6 py-4">
            {section === "appearance" && <AppearanceSection />}
            {section === "reader" && <ReaderSection />}
            {section === "library" && <LibrarySection />}
            {section === "privacy" && <PrivacySection />}
            {section === "keyboard" && <KeyboardSection />}
            {section === "about" && <AboutSection />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-border py-3.5 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[13px] font-medium">{title}</div>
        {description && <div className="mt-0.5 text-[12px] leading-relaxed text-muted">{description}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      value={String(value)}
      onChange={(e) => {
        const raw = e.target.value;
        const match = options.find((o) => String(o.value) === raw);
        if (match) onChange(match.value);
      }}
      className="h-8 min-w-[170px] rounded-md border border-border bg-surface px-2 text-[13px] text-text outline-none focus:border-accent"
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function useSetting<K extends keyof SettingsT>(key: K): [SettingsT[K], (v: SettingsT[K]) => void] {
  const value = useApp((s) => s.settings[key]);
  return [value, (v) => updateSetting(key, v)];
}

function AppearanceSection() {
  const [theme, setTheme] = useSetting("theme");
  const [accent, setAccent] = useSetting("accent");
  const [density, setDensity] = useSetting("density");
  const [uiScale, setUiScale] = useSetting("uiScale");
  const [highContrast, setHighContrast] = useSetting("highContrast");
  const [reduceMotion, setReduceMotion] = useSetting("reduceMotion");
  return (
    <>
      <Row title="Theme" description="Match Windows follows your system's light or dark mode.">
        <Segmented
          label="Theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: "system", label: "Windows", icon: <Monitor size={14} /> },
            { value: "light", label: "Light", icon: <Sun size={14} /> },
            { value: "dark", label: "Dark", icon: <Moon size={14} /> },
          ]}
        />
      </Row>
      <Row title="Accent colour">
        <div className="flex items-center gap-2" role="radiogroup" aria-label="Accent colour">
          {ACCENTS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={accent.toLowerCase() === c}
              aria-label={c}
              onClick={() => setAccent(c)}
              className={cx(
                "h-6 w-6 rounded-full ring-offset-2 ring-offset-elevated transition-shadow",
                accent.toLowerCase() === c && "ring-2 ring-text",
              )}
              style={{ background: c }}
            />
          ))}
          <label className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-border-strong" title="Custom colour">
            <input
              type="color"
              value={accent}
              onChange={(e) => setAccent(e.target.value)}
              className="absolute -inset-2 h-10 w-10 cursor-pointer opacity-0"
              aria-label="Custom accent colour"
            />
            <span className="block h-full w-full" style={{ background: "conic-gradient(#e36d6d,#e3a33b,#45b97c,#3fb6c9,#5b8cff,#a57cf2,#e36d6d)" }} />
          </label>
        </div>
      </Row>
      <Row title="Interface density" description="Controls toolbar height and spacing.">
        <Segmented
          label="Density"
          value={density}
          onChange={setDensity}
          options={[
            { value: "compact", label: "Compact" },
            { value: "comfortable", label: "Comfortable" },
            { value: "spacious", label: "Spacious" },
          ]}
        />
      </Row>
      <Row title="Interface text size" description="Scales menus, panels and labels. Document zoom is separate.">
        <Select
          label="Interface text size"
          value={uiScale}
          onChange={setUiScale}
          options={[
            { value: 0.9, label: "Small (90%)" },
            { value: 1, label: "Default (100%)" },
            { value: 1.1, label: "Large (110%)" },
            { value: 1.25, label: "Larger (125%)" },
            { value: 1.4, label: "Largest (140%)" },
          ]}
        />
      </Row>
      <Row title="High contrast" description="Stronger borders and text for easier reading.">
        <Toggle label="High contrast" checked={highContrast} onChange={setHighContrast} />
      </Row>
      <Row title="Reduce motion" description="Turns off interface animations.">
        <Toggle label="Reduce motion" checked={reduceMotion} onChange={setReduceMotion} />
      </Row>
    </>
  );
}

function ReaderSection() {
  const [defaultZoom, setDefaultZoom] = useSetting("defaultZoom");
  const [defaultLayout, setDefaultLayout] = useSetting("defaultLayout");
  const [showSidebar, setShowSidebar] = useSetting("showSidebar");
  const [pageTone, setPageTone] = useSetting("pageTone");
  const [restorePosition, setRestorePosition] = useSetting("restorePosition");
  const [confirmLinks, setConfirmLinks] = useSetting("confirmExternalLinks");
  return (
    <>
      <Row title="Default zoom" description="Used when a document is opened for the first time.">
        <Select
          label="Default zoom"
          value={defaultZoom}
          onChange={setDefaultZoom}
          options={[
            { value: "auto", label: "Automatic" },
            { value: "page-width", label: "Fit width" },
            { value: "page-fit", label: "Fit page" },
            { value: "page-actual", label: "Actual size" },
            { value: "1", label: "100%" },
            { value: "1.25", label: "125%" },
            { value: "1.5", label: "150%" },
          ]}
        />
      </Row>
      <Row title="Default page layout">
        <Select<LayoutMode>
          label="Default page layout"
          value={defaultLayout}
          onChange={setDefaultLayout}
          options={[
            { value: "continuous", label: "Continuous scrolling" },
            { value: "single", label: "Single page" },
            { value: "spread", label: "Two pages" },
            { value: "cover", label: "Two pages with cover" },
            { value: "horizontal", label: "Horizontal scrolling" },
          ]}
        />
      </Row>
      <Row title="Show sidebar when opening documents">
        <Toggle label="Show sidebar" checked={showSidebar} onChange={setShowSidebar} />
      </Row>
      <Row title="Page colours" description="Night inverts page colours for reading in the dark.">
        <Segmented<PageTone>
          label="Page colours"
          value={pageTone}
          onChange={setPageTone}
          options={[
            { value: "original", label: "Original" },
            { value: "sepia", label: "Sepia" },
            { value: "night", label: "Night" },
          ]}
        />
      </Row>
      <Row title="Reopen documents where you left off" description="Restores the page, zoom and layout.">
        <Toggle label="Restore reading position" checked={restorePosition} onChange={setRestorePosition} />
      </Row>
      <Row title="Ask before opening web links" description="Links inside documents never open without your confirmation.">
        <Toggle label="Confirm external links" checked={confirmLinks} onChange={setConfirmLinks} />
      </Row>
    </>
  );
}

function LibrarySection() {
  const [restoreSession, setRestoreSession] = useSetting("restoreSession");
  const [recentLimit, setRecentLimit] = useSetting("recentLimit");
  const [thumbnails, setThumbnails] = useSetting("thumbnails");
  const [openWith, setOpenWith] = useState<boolean | null>(null);

  useEffect(() => {
    backend.openWithStatus().then(setOpenWith).catch(() => setOpenWith(null));
  }, []);

  return (
    <>
      <Row title="Reopen tabs on startup" description="Restores the documents that were open when VEYRA closed.">
        <Toggle label="Reopen tabs" checked={restoreSession} onChange={setRestoreSession} />
      </Row>
      <Row title="Recent documents to keep">
        <Select
          label="Recent documents to keep"
          value={recentLimit}
          onChange={setRecentLimit}
          options={[20, 40, 60, 100, 200].map((n) => ({ value: n, label: `${n} documents` }))}
        />
      </Row>
      <Row title="Cover thumbnails" description="Saves a small preview of page 1 for the library. The document itself is never copied.">
        <Toggle label="Cover thumbnails" checked={thumbnails} onChange={setThumbnails} />
      </Row>
      <Row
        title="Show VEYRA in “Open with”"
        description="Adds VEYRA to the Windows “Open with” menu for PDF files. Your default PDF app is not changed."
      >
        <Toggle
          label="Show in Open with"
          checked={!!openWith}
          onChange={async (v) => {
            try {
              await backend.setOpenWith(v);
              setOpenWith(v);
              toast(v ? "VEYRA now appears in “Open with” for PDF files." : "Removed from “Open with”.", "success");
            } catch (e) {
              toast(errorMessage(e), "error");
            }
          }}
        />
      </Row>
      <Row title="Back up library" description="Saves bookmarks, reading positions, settings and history to a single file.">
        <Button onClick={backupLibrary}>Back up…</Button>
      </Row>
    </>
  );
}

function PrivacySection() {
  const [dataDir, setDataDir] = useState<string>("");
  useEffect(() => {
    backend.appDataDir().then(setDataDir).catch(() => setDataDir(""));
  }, []);
  return (
    <>
      <div className="mb-2 mt-1 flex gap-3 rounded-lg border border-border bg-surface p-4 text-[12.5px] leading-relaxed text-muted">
        <Shield size={18} className="mt-0.5 shrink-0 text-accent" />
        <p>
          VEYRA works entirely offline. It has no accounts, analytics or telemetry, and it never uploads your documents.
          The only time anything goes online is when you confirm opening a web link from a document.
        </p>
      </div>
      <Row title="Library data location" description={dataDir || "—"}>
        <div className="flex gap-2">
          <Button disabled={!dataDir} onClick={() => copyText(dataDir, "Path copied")}>
            Copy
          </Button>
          <Button disabled={!dataDir} icon={<FolderSearch size={14} />} onClick={() => revealInExplorer(`${dataDir}\\veyra.db`)}>
            Show
          </Button>
        </div>
      </Row>
      <Row
        title="Clear reading history"
        description="Removes recent documents and saved reading positions. Pinned, favourite and bookmarked documents are kept."
      >
        <Button
          variant="danger"
          onClick={async () => {
            const ok = await confirmDialog({
              title: "Clear reading history?",
              message:
                "Recent documents and every saved reading position will be removed. Pinned, favourite and bookmarked documents stay. Your files are not touched.",
              confirmLabel: "Clear history",
              danger: true,
            });
            if (ok) await clearHistory();
          }}
        >
          Clear…
        </Button>
      </Row>
      <Row title="Reset settings" description="Restores every setting to its default. Your library is kept.">
        <Button
          onClick={async () => {
            const ok = await confirmDialog({ title: "Reset all settings?", confirmLabel: "Reset", danger: true });
            if (ok) {
              resetSettings();
              toast("Settings reset.", "success");
            }
          }}
        >
          Reset…
        </Button>
      </Row>
    </>
  );
}

const SHORTCUTS: Array<[string, Array<[string, string]>]> = [
  [
    "General",
    [
      ["Command palette", "Ctrl+K"],
      ["Open document", "Ctrl+O"],
      ["Settings", "Ctrl+,"],
      ["Library", "Alt+Home"],
      ["Full screen", "F11"],
    ],
  ],
  [
    "Tabs",
    [
      ["Next / previous tab", "Ctrl+Tab / Ctrl+Shift+Tab"],
      ["Close tab", "Ctrl+W"],
      ["Reopen closed tab", "Ctrl+Shift+T"],
    ],
  ],
  [
    "Reading",
    [
      ["Find", "Ctrl+F"],
      ["Next / previous match", "F3 / Shift+F3"],
      ["Go to page", "Ctrl+G"],
      ["First / last page", "Home / End"],
      ["Back / forward", "Alt+Left / Alt+Right"],
      ["Bookmark page", "Ctrl+B"],
      ["Document information", "Ctrl+D"],
      ["Toggle sidebar", "F4"],
      ["Rotate", "Ctrl+R / Ctrl+Shift+R"],
    ],
  ],
  [
    "Zoom & modes",
    [
      ["Zoom in / out", "Ctrl++ / Ctrl+-"],
      ["Zoom around pointer", "Ctrl+Mouse wheel"],
      ["Fit page / actual size / fit width", "Ctrl+0 / Ctrl+1 / Ctrl+2"],
      ["Presentation", "F5"],
      ["Focus mode", "Ctrl+Shift+F"],
      ["Leave presentation or focus mode", "Esc"],
    ],
  ],
];

function KeyboardSection() {
  return (
    <div className="space-y-6 pb-2">
      {SHORTCUTS.map(([group, rows]) => (
        <section key={group}>
          <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">{group}</h4>
          {rows.map(([label, keys]) => (
            <div key={label} className="flex items-center justify-between border-b border-border py-2 text-[13px] last:border-b-0">
              <span>{label}</span>
              <span className="flex flex-wrap justify-end gap-1">
                {keys.split(" / ").map((k, i) => (
                  <span key={k} className="flex items-center gap-1">
                    {i > 0 && <span className="text-subtle">/</span>}
                    <Kbd>{k}</Kbd>
                  </span>
                ))}
              </span>
            </div>
          ))}
        </section>
      ))}
      <p className="text-[12px] text-subtle">Custom shortcuts are planned for a later version.</p>
    </div>
  );
}

function AboutSection() {
  return (
    <div className="text-[13px] leading-relaxed text-muted">
      <div className="flex items-center gap-3">
        <img src="/veyra-icon.png" alt="" className="h-12 w-12" />
        <div>
          <div className="font-display text-[18px] font-semibold text-text">VEYRA</div>
          <div className="text-[12px]">Version 0.1.0 · Milestone 1</div>
        </div>
      </div>
      <p className="mt-5">An offline document workspace for Windows. This version focuses on a fast, polished PDF reader.</p>
      <h4 className="mb-1.5 mt-6 text-[11px] font-semibold uppercase tracking-wide text-subtle">Open-source components</h4>
      <ul className="space-y-1 text-[12.5px]">
        <li>PDF.js (Mozilla) — Apache License 2.0</li>
        <li>Tauri — MIT / Apache License 2.0</li>
        <li>React — MIT License</li>
        <li>SQLite — Public domain</li>
        <li>Lucide icons — ISC License</li>
        <li>Tailwind CSS — MIT License</li>
      </ul>
    </div>
  );
}
