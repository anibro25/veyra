import { useEffect, useMemo, useState, type ReactNode } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  BookOpen,
  Database,
  FolderSearch,
  Headphones,
  ImageIcon,
  Info,
  Keyboard,
  Link2,
  Monitor,
  Moon,
  Palette,
  PenLine,
  PenTool,
  Plus,
  RotateCcw,
  Shield,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { backend, errorMessage } from "../lib/backend";
import { backupLibrary, copyText, revealInExplorer } from "../lib/actions";
import { clearHistory, confirmDialog, resetSettings, toast, updateSetting, useApp } from "../store/app";
import { DEFAULT_HIGHLIGHT_COLORS, DEFAULT_PEN_COLORS, type LayoutMode, type PageTone, type Profile, type Settings as SettingsT, type SignatureRow } from "../lib/types";
import { COMMANDS, bindingsFor } from "../lib/commands";
import { displayKey, eventToKey } from "../lib/keys";
import { Button, IconButton, Kbd, Segmented, Toggle, cx } from "./ui/controls";
import { SignatureDialog } from "./ToolDialogs";
import { WALLPAPER_PRESETS } from "../lib/wallpapers";
import { openMusic } from "../lib/music/player";

type Section = "appearance" | "reader" | "pen" | "fill" | "links" | "music" | "library" | "privacy" | "keyboard" | "about";

const SECTIONS: Array<{ id: Section; label: string; icon: ReactNode }> = [
  { id: "appearance", label: "Appearance", icon: <Palette size={16} /> },
  { id: "reader", label: "Reader", icon: <BookOpen size={16} /> },
  { id: "pen", label: "Pen & annotations", icon: <PenTool size={16} /> },
  { id: "fill", label: "Fill & Sign", icon: <PenLine size={16} /> },
  { id: "links", label: "Links & Obsidian", icon: <Link2 size={16} /> },
  { id: "music", label: "Music", icon: <Headphones size={16} /> },
  { id: "library", label: "Documents & library", icon: <Database size={16} /> },
  { id: "privacy", label: "Privacy", icon: <Shield size={16} /> },
  { id: "keyboard", label: "Keyboard shortcuts", icon: <Keyboard size={16} /> },
  { id: "about", label: "About", icon: <Info size={16} /> },
];

const ACCENTS = ["#5b8cff", "#3fb6c9", "#45b97c", "#e3a33b", "#e36d6d", "#a57cf2", "#8a94a8"];

export function SettingsDialog() {
  const open = useApp((s) => s.settingsOpen);
  if (!open) return null;
  return <SettingsPanel />;
}

function SettingsPanel() {
  const requested = useApp((s) => s.settingsSection);
  const [section, setSection] = useState<Section>((requested as Section) || "appearance");
  const close = () => useApp.setState({ settingsOpen: false, settingsSection: null });

  return (
    <div className="anim-fade fixed inset-0 z-[75] flex items-center justify-center bg-black/35 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !(e.target as HTMLElement).dataset.recording) {
            e.stopPropagation();
            close();
          }
        }}
        className="anim-pop flex h-[min(700px,90vh)] w-full max-w-[920px] overflow-hidden rounded-xl border border-border bg-elevated shadow-[var(--shadow)]"
      >
        <nav className="flex w-[220px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border bg-surface p-2" aria-label="Settings sections">
          <h2 className="px-2.5 pb-3 pt-2 font-display text-[15px] font-semibold">Settings</h2>
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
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
            {section === "pen" && <PenSection />}
            {section === "fill" && <FillSection />}
            {section === "links" && <LinksSection />}
            {section === "music" && <MusicSection />}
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

function Row({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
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

function Heading({ children }: { children: ReactNode }) {
  return <h4 className="mb-1 mt-5 text-[11px] font-semibold uppercase tracking-wide text-subtle first:mt-0">{children}</h4>;
}

function Select<T extends string | number>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <select
      aria-label={label}
      value={String(value)}
      onChange={(e) => {
        const match = options.find((o) => String(o.value) === e.target.value);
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

function Slider({ value, min, max, step, onChange, label, format }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; format: (v: number) => string }) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={local}
        aria-label={label}
        onChange={(e) => setLocal(Number(e.target.value))}
        onPointerUp={() => onChange(local)}
        onKeyUp={() => onChange(local)}
        className="w-40 accent-[var(--accent)]"
      />
      <span className="w-12 text-right text-[12px] tabular-nums text-muted">{format(local)}</span>
    </div>
  );
}

function useSetting<K extends keyof SettingsT>(key: K): [SettingsT[K], (v: SettingsT[K]) => void] {
  const value = useApp((s) => s.settings[key]);
  return [value, (v) => updateSetting(key, v)];
}

// ---------------------------------------------------------------- appearance

function AppearanceSection() {
  const [theme, setTheme] = useSetting("theme");
  const [accent, setAccent] = useSetting("accent");
  const [density, setDensity] = useSetting("density");
  const [uiScale, setUiScale] = useSetting("uiScale");
  const [highContrast, setHighContrast] = useSetting("highContrast");
  const [reduceMotion, setReduceMotion] = useSetting("reduceMotion");
  const [wallpaper, setWallpaper] = useSetting("wallpaper");
  const [blur, setBlur] = useSetting("wallpaperBlur");
  const [dim, setDim] = useSetting("wallpaperDim");
  const [glass, setGlass] = useSetting("glass");
  const [behind, setBehind] = useSetting("wallpaperBehindPages");
  const wallpaperUrl = useApp((s) => s.wallpaperUrl);
  const custom = wallpaper && !wallpaper.startsWith("preset:");

  const chooseImage = async () => {
    const picked = await openDialog({ multiple: false, title: "Choose a wallpaper", filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }] });
    if (!picked || Array.isArray(picked)) return;
    try {
      setWallpaper(await backend.importWallpaper(picked));
    } catch (e) {
      toast(errorMessage(e), "error");
    }
  };

  const tile = (active: boolean) =>
    cx("relative h-[62px] w-[96px] shrink-0 overflow-hidden rounded-lg border-2 transition-colors", active ? "border-accent" : "border-border hover:border-border-strong");

  return (
    <>
      <Heading>Theme</Heading>
      <Row title="Colour mode" description="Windows follows your system's light or dark mode.">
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
              className={cx("h-6 w-6 rounded-full ring-offset-2 ring-offset-elevated transition-shadow", accent.toLowerCase() === c && "ring-2 ring-text")}
              style={{ background: c }}
            />
          ))}
          <label className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-border-strong" title="Custom colour">
            <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="absolute -inset-2 h-10 w-10 cursor-pointer opacity-0" aria-label="Custom accent colour" />
            <span className="block h-full w-full" style={{ background: "conic-gradient(#e36d6d,#e3a33b,#45b97c,#3fb6c9,#5b8cff,#a57cf2,#e36d6d)" }} />
          </label>
        </div>
      </Row>

      <Heading>Wallpaper</Heading>
      <div className="flex flex-wrap gap-2 py-2">
        <button type="button" onClick={() => setWallpaper("")} className={tile(!wallpaper)} aria-label="No wallpaper">
          <span className="flex h-full items-center justify-center bg-surface-2 text-[11.5px] text-muted">None</span>
        </button>
        {Object.entries(WALLPAPER_PRESETS).map(([id, p]) => (
          <button key={id} type="button" onClick={() => setWallpaper(id)} className={tile(wallpaper === id)} aria-label={`${p.label} wallpaper`} title={p.label}>
            <span className="block h-full w-full" style={{ backgroundImage: p.css, backgroundSize: "cover" }} />
            <span className="absolute bottom-1 left-1.5 text-[10.5px] font-medium text-white drop-shadow">{p.label}</span>
          </button>
        ))}
        <button type="button" onClick={chooseImage} className={tile(!!custom)} aria-label="Choose your own image">
          {custom && wallpaperUrl ? (
            <img src={wallpaperUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full flex-col items-center justify-center gap-1 bg-surface-2 text-[11px] text-muted">
              <ImageIcon size={16} /> Your image…
            </span>
          )}
        </button>
      </div>
      {wallpaper && (
        <>
          <Row title="Panel transparency" description="How much of the wallpaper shows through the toolbars and sidebars.">
            <Slider value={glass} min={0} max={1} step={0.05} onChange={setGlass} label="Panel transparency" format={(v) => `${Math.round(v * 100)}%`} />
          </Row>
          <Row title="Wallpaper blur">
            <Slider value={blur} min={0} max={40} step={1} onChange={setBlur} label="Wallpaper blur" format={(v) => `${v}px`} />
          </Row>
          <Row title="Dim wallpaper" description="Darkens the picture to keep text readable.">
            <Slider value={dim} min={0} max={0.8} step={0.05} onChange={setDim} label="Dim wallpaper" format={(v) => `${Math.round(v * 100)}%`} />
          </Row>
          <Row title="Show behind pages" description="Let the wallpaper fill the space around document pages.">
            <Toggle label="Show behind pages" checked={behind} onChange={setBehind} />
          </Row>
          {custom && (
            <Row title="Change image">
              <Button onClick={chooseImage}>Choose…</Button>
            </Row>
          )}
        </>
      )}

      <Heading>Layout</Heading>
      <Row title="Interface density" description="Controls toolbar height and spacing.">
        <Segmented label="Density" value={density} onChange={setDensity} options={[{ value: "compact", label: "Compact" }, { value: "comfortable", label: "Comfortable" }, { value: "spacious", label: "Spacious" }]} />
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
      <Row title="High contrast" description="Stronger borders and text; turns off transparency.">
        <Toggle label="High contrast" checked={highContrast} onChange={setHighContrast} />
      </Row>
      <Row title="Reduce motion" description="Turns off interface animations.">
        <Toggle label="Reduce motion" checked={reduceMotion} onChange={setReduceMotion} />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- reader

function ReaderSection() {
  const [defaultZoom, setDefaultZoom] = useSetting("defaultZoom");
  const [defaultLayout, setDefaultLayout] = useSetting("defaultLayout");
  const [showSidebar, setShowSidebar] = useSetting("showSidebar");
  const [pageTone, setPageTone] = useSetting("pageTone");
  const [restorePosition, setRestorePosition] = useSetting("restorePosition");
  const [confirmLinks, setConfirmLinks] = useSetting("confirmExternalLinks");
  const [syncScroll, setSyncScroll] = useSetting("syncScroll");
  const [, setPanels] = useSetting("panels");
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
      <Row title="Sidebar sections" description="Use each section's “…” menu to move it between the left and right sidebars, or reorder it.">
        <Button
          icon={<RotateCcw size={14} />}
          onClick={() => setPanels({ left: ["thumbnails", "bookmarks", "outline", "annotations"], right: ["info"], collapsed: ["outline"] })}
        >
          Reset layout
        </Button>
      </Row>
      <Row title="Page colours" description="Night inverts page colours for reading in the dark.">
        <Segmented<PageTone> label="Page colours" value={pageTone} onChange={setPageTone} options={[{ value: "original", label: "Original" }, { value: "sepia", label: "Sepia" }, { value: "night", label: "Night" }]} />
      </Row>
      <Row title="Reopen documents where you left off" description="Restores the page, zoom and layout.">
        <Toggle label="Restore reading position" checked={restorePosition} onChange={setRestorePosition} />
      </Row>
      <Row title="Scroll split panes together" description="Can also be toggled from the button between the panes.">
        <Toggle label="Synchronized scrolling" checked={syncScroll} onChange={setSyncScroll} />
      </Row>
      <Row title="Ask before opening web links" description="Links inside documents never open without your confirmation.">
        <Toggle label="Confirm external links" checked={confirmLinks} onChange={setConfirmLinks} />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- pen

function PaletteEditor({ colors, onChange, defaults }: { colors: string[]; onChange: (c: string[]) => void; defaults: string[] }) {
  return (
    <div className="flex items-center gap-1.5">
      {colors.map((c, i) => (
        <label key={i} className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-black/15" title="Click to change">
          <input type="color" value={c} onChange={(e) => onChange(colors.map((x, j) => (j === i ? e.target.value : x)))} className="absolute -inset-2 h-10 w-10 cursor-pointer opacity-0" aria-label={`Colour ${i + 1}`} />
          <span className="block h-full w-full" style={{ background: c }} />
        </label>
      ))}
      <IconButton size="sm" label="Reset colours" onClick={() => onChange(defaults)}>
        <RotateCcw size={13} />
      </IconButton>
    </div>
  );
}

function PenSection() {
  const [penOnly, setPenOnly] = useSetting("penOnly");
  const [pressure, setPressure] = useSetting("pressure");
  const [smoothing, setSmoothing] = useSetting("smoothing");
  const [returnToSelect, setReturnToSelect] = useSetting("returnToSelect");
  const [penColors, setPenColors] = useSetting("penColors");
  const [highlightColors, setHighlightColors] = useSetting("highlightColors");
  return (
    <>
      <Row title="Draw with pen only" description="With a stylus, your finger scrolls and zooms while the pen draws (palm rejection).">
        <Toggle label="Draw with pen only" checked={penOnly} onChange={setPenOnly} />
      </Row>
      <Row title="Pen pressure" description="Strokes get thicker the harder you press (pen input).">
        <Toggle label="Pen pressure" checked={pressure} onChange={setPressure} />
      </Row>
      <Row title="Stroke smoothing" description="Higher values give steadier handwriting.">
        <Slider value={smoothing} min={0} max={1} step={0.05} onChange={setSmoothing} label="Stroke smoothing" format={(v) => `${Math.round(v * 100)}%`} />
      </Row>
      <Row title="Return to Select after placing" description="After adding a shape, text box or note, switch back to the Select tool.">
        <Toggle label="Return to Select" checked={returnToSelect} onChange={setReturnToSelect} />
      </Row>
      <Row title="Pen colours">
        <PaletteEditor colors={penColors} onChange={setPenColors} defaults={DEFAULT_PEN_COLORS} />
      </Row>
      <Row title="Highlighter colours">
        <PaletteEditor colors={highlightColors} onChange={setHighlightColors} defaults={DEFAULT_HIGHLIGHT_COLORS} />
      </Row>
      <p className="mt-4 text-[12px] leading-relaxed text-subtle">
        Tip: use the Lasso (L) to select handwriting, then drag to move it, use the corners to resize, change its colour, or copy and paste it — even into other apps as a picture.
      </p>
    </>
  );
}

// ---------------------------------------------------------------- fill & sign

function FillSection() {
  const [profile, setProfile] = useSetting("profile");
  const [draft, setDraft] = useState<Profile>(profile);
  const [signatures, setSignatures] = useState<SignatureRow[]>([]);
  const [dialog, setDialog] = useState(false);
  useEffect(() => {
    backend.listSignatures().then(setSignatures).catch(() => setSignatures([]));
  }, []);
  const fields: Array<[keyof Profile, string]> = [
    ["fullName", "Full name"],
    ["email", "Email"],
    ["phone", "Phone"],
    ["company", "Company"],
    ["address", "Street address"],
    ["city", "City"],
    ["postalCode", "Postal code"],
    ["country", "Country"],
  ];
  return (
    <>
      <Heading>Auto-fill profile</Heading>
      <p className="mb-3 text-[12px] leading-relaxed text-muted">Used to fill matching form fields and to insert your details anywhere on a page. Stored only on this computer.</p>
      <div className="grid grid-cols-2 gap-3">
        {fields.map(([key, label]) => (
          <label key={key} className="flex flex-col gap-1 text-[12px] text-muted">
            {label}
            <input
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              onBlur={() => setProfile(draft)}
              className="h-8 rounded-md border border-border bg-surface px-2.5 text-[13px] text-text outline-none focus:border-accent"
            />
          </label>
        ))}
      </div>

      <Heading>Signatures</Heading>
      <div className="flex flex-wrap gap-3 py-2">
        {signatures.map((s) => (
          <div key={s.id} className="group relative flex h-[84px] w-[180px] flex-col overflow-hidden rounded-lg border border-border bg-white">
            <img src={s.data} alt={s.name} className="min-h-0 flex-1 object-contain p-2" />
            <div className="flex items-center justify-between border-t border-black/10 px-2 py-1 text-[11px] text-[#1f2430]">
              <span className="truncate">{s.name}</span>
              <button
                type="button"
                aria-label={`Delete ${s.name}`}
                onClick={async () => {
                  const ok = await confirmDialog({ title: "Delete this signature?", confirmLabel: "Delete", danger: true });
                  if (!ok) return;
                  await backend.deleteSignature(s.id).catch((e) => toast(errorMessage(e), "error"));
                  setSignatures((list) => list.filter((x) => x.id !== s.id));
                }}
                className="rounded p-0.5 text-[#8a92a3] hover:text-[#e5484d]"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        ))}
        <button type="button" onClick={() => setDialog(true)} className="flex h-[84px] w-[180px] flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-border text-[12px] text-muted hover:border-accent hover:text-text">
          <Plus size={16} /> New signature
        </button>
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-subtle">These are image signatures. Certificate-based (PKI) digital signing is planned for a later version.</p>
      {dialog && <SignatureDialog onClose={() => setDialog(false)} onCreated={(s) => setSignatures((list) => [s, ...list])} />}
    </>
  );
}

// ---------------------------------------------------------------- links

function MusicSection() {
  const [online, setOnline] = useSetting("musicOnline");
  const [source, setSource] = useSetting("musicSource");
  const [lyrics, setLyrics] = useSetting("musicShowLyrics");
  const [video, setVideo] = useSetting("musicShowVideo");
  const [resume, setResume] = useSetting("musicResume");
  const [size, setSize] = useSetting("musicLyricsSize");
  const folders = useApp((s) => s.settings.musicFolders);
  return (
    <>
      <p className="mb-2 text-[12.5px] leading-relaxed text-muted">
        Play music without leaving your documents: open it from the headphones button in the title bar or with <Kbd>Ctrl+Alt+M</Kbd>. Play/pause is <Kbd>Ctrl+Alt+Space</Kbd>.
      </p>
      <Heading>Sources</Heading>
      <Row
        title="Online music"
        description="YouTube search, YouTube and Spotify links, Audius, internet radio and lyrics from LRCLIB. Only music requests use the internet; documents never leave this computer."
      >
        <Toggle label="Online music" checked={online} onChange={setOnline} />
      </Row>
      <Row title="Search with" description="Audius has free music from independent artists.">
        <Segmented label="Default music search" value={source} onChange={setSource} options={[{ value: "youtube", label: "YouTube" }, { value: "audius", label: "Audius" }]} />
      </Row>
      <Row title="Music folders" description={folders.length ? folders.join(" · ") : "Add folders in the music player under My music."}>
        <Button
          onClick={() => {
            useApp.setState({ settingsOpen: false, settingsSection: null });
            openMusic("files");
          }}
        >
          Manage
        </Button>
      </Row>
      <Heading>Player</Heading>
      <Row title="Show lyrics first" description="Live, time-synced lyrics when available; otherwise plain lyrics.">
        <Toggle label="Show lyrics first" checked={lyrics} onChange={setLyrics} />
      </Row>
      <Row title="Lyrics size">
        <div className="flex items-center gap-2">
          <input type="range" min={12} max={26} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Lyrics size" className="w-32 accent-[var(--accent)]" />
          <span className="w-8 text-right text-[12px] tabular-nums text-muted">{size}px</span>
        </div>
      </Row>
      <Row title="Show YouTube videos" description="Off keeps it to audio only, for fewer distractions.">
        <Toggle label="Show YouTube videos" checked={video} onChange={setVideo} />
      </Row>
      <Row title="Remember the queue" description="Reopen VEYRA with the same songs, paused where you left off.">
        <Toggle label="Remember the queue" checked={resume} onChange={setResume} />
      </Row>
    </>
  );
}

function LinksSection() {
  const [linkFormat, setLinkFormat] = useSetting("linkFormat");
  const platform = useApp((s) => s.platform);
  const [registered, setRegistered] = useState<boolean | null>(null);
  useEffect(() => {
    backend.linkProtocolStatus().then(setRegistered).catch(() => setRegistered(null));
  }, []);
  return (
    <>
      <p className="mb-2 text-[12.5px] leading-relaxed text-muted">
        Every page, area and text selection can be linked. Links look like <code className="rounded bg-surface-2 px-1 font-mono text-[11.5px]">veyra://open?file=…&page=5&rect=…</code> and open the exact spot with a brief highlight.
      </p>
      <Row title="Copied link format" description="Markdown links paste nicely into Obsidian and other notes apps.">
        <Segmented label="Link format" value={linkFormat} onChange={setLinkFormat} options={[{ value: "markdown", label: "Markdown" }, { value: "url", label: "Plain link" }]} />
      </Row>
      <Row
        title="Open veyra:// links from other apps"
        description={platform === "windows" ? "Lets Obsidian, browsers and other apps open VEYRA links. Only affects your Windows account." : "Available on Windows in this version."}
      >
        <Toggle
          label="Register veyra:// links"
          checked={!!registered}
          onChange={async (v) => {
            try {
              await backend.setLinkProtocol(v);
              setRegistered(v);
              toast(v ? "veyra:// links now open in VEYRA" : "veyra:// links unregistered", "success");
            } catch (e) {
              toast(errorMessage(e), "error");
            }
          }}
        />
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- library

function LibrarySection() {
  const [restoreSession, setRestoreSession] = useSetting("restoreSession");
  const [recentLimit, setRecentLimit] = useSetting("recentLimit");
  const [thumbnails, setThumbnails] = useSetting("thumbnails");
  const [backupOnSave, setBackupOnSave] = useSetting("backupOnSave");
  const [openWith, setOpenWith] = useState<boolean | null>(null);
  useEffect(() => {
    backend.openWithStatus().then(setOpenWith).catch(() => setOpenWith(null));
  }, []);
  return (
    <>
      <Row title="Reopen tabs on startup" description="Restores tabs, groups, split view and the canvas drawer.">
        <Toggle label="Reopen tabs" checked={restoreSession} onChange={setRestoreSession} />
      </Row>
      <Row title="Recent documents to keep">
        <Select label="Recent documents to keep" value={recentLimit} onChange={setRecentLimit} options={[20, 40, 60, 100, 200].map((n) => ({ value: n, label: `${n} documents` }))} />
      </Row>
      <Row title="Cover thumbnails" description="Saves a small preview of page 1 for the library. The document itself is never copied.">
        <Toggle label="Cover thumbnails" checked={thumbnails} onChange={setThumbnails} />
      </Row>
      <Row title="Back up before saving" description="When you save page or form changes, the previous version is kept in VEYRA's backups folder (newest 40).">
        <div className="flex items-center gap-2">
          <IconButton size="sm" label="Show backups folder" onClick={async () => revealInExplorer(await backend.backupsDir())}>
            <FolderSearch size={14} />
          </IconButton>
          <Toggle label="Back up before saving" checked={backupOnSave} onChange={setBackupOnSave} />
        </div>
      </Row>
      <Row title="Show VEYRA in “Open with”" description="Adds VEYRA to the Windows “Open with” menu for PDF files. Your default PDF app is not changed.">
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
      <Row title="Back up library" description="Saves bookmarks, annotations, canvases, signatures, reading positions and settings to a single file.">
        <Button onClick={backupLibrary}>Back up…</Button>
      </Row>
    </>
  );
}

// ---------------------------------------------------------------- privacy

function PrivacySection() {
  const [dataDir, setDataDir] = useState("");
  useEffect(() => {
    backend.appDataDir().then(setDataDir).catch(() => setDataDir(""));
  }, []);
  return (
    <>
      <div className="mb-2 mt-1 flex gap-3 rounded-lg border border-border bg-surface p-4 text-[12.5px] leading-relaxed text-muted">
        <Shield size={18} className="mt-0.5 shrink-0 text-accent" />
        <p>
          VEYRA works entirely offline. It has no accounts, analytics or telemetry, and it never uploads your documents. The only time anything goes online is when you confirm opening a web link from a document.
        </p>
      </div>
      <Row title="Library data location" description={dataDir || "—"}>
        <div className="flex gap-2">
          <Button disabled={!dataDir} onClick={() => copyText(dataDir, "Path copied")}>
            Copy
          </Button>
          <Button disabled={!dataDir} icon={<FolderSearch size={14} />} onClick={() => revealInExplorer(`${dataDir}${dataDir.includes("\\") ? "\\" : "/"}veyra.db`)}>
            Show
          </Button>
        </div>
      </Row>
      <Row title="Clear reading history" description="Removes recent documents and saved reading positions. Pinned, favourite, bookmarked and annotated documents are kept.">
        <Button
          variant="danger"
          onClick={async () => {
            const ok = await confirmDialog({
              title: "Clear reading history?",
              message: "Recent documents and every saved reading position will be removed. Pinned, favourite, bookmarked and annotated documents stay. Your files are not touched.",
              confirmLabel: "Clear history",
              danger: true,
            });
            if (ok) await clearHistory();
          }}
        >
          Clear…
        </Button>
      </Row>
      <Row title="Reset settings" description="Restores every setting to its default. Your library, profile and signatures are kept.">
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

// ---------------------------------------------------------------- keyboard

function KeyboardSection() {
  const keymap = useApp((s) => s.settings.keymap);
  const [query, setQuery] = useState("");
  const [recording, setRecording] = useState<string | null>(null);

  const conflicts = useMemo(() => {
    const seen = new Map<string, string[]>();
    for (const c of COMMANDS) for (const k of keymap[c.id] ?? c.keys ?? []) seen.set(k, [...(seen.get(k) ?? []), c.id]);
    return seen;
  }, [keymap]);

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecording(null);
        return;
      }
      const key = eventToKey(e);
      if (!key) return;
      const cmd = COMMANDS.find((c) => c.id === recording)!;
      const next = { ...keymap };
      // Taking a key away from another command keeps every shortcut unique.
      for (const other of COMMANDS) {
        if (other.id === cmd.id) continue;
        const list = next[other.id] ?? other.keys ?? [];
        if (list.includes(key)) {
          next[other.id] = list.filter((k) => k !== key);
          toast(`“${key}” was moved from “${other.label}”`, "info");
        }
      }
      const current = next[cmd.id] ?? cmd.keys ?? [];
      next[cmd.id] = [...current.filter((k) => k !== key), key];
      updateSetting("keymap", next);
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, keymap]);

  const q = query.trim().toLowerCase();
  const list = COMMANDS.filter((c) => !q || `${c.label} ${c.group} ${(keymap[c.id] ?? c.keys ?? []).join(" ")}`.toLowerCase().includes(q));
  const groups = [...new Set(list.map((c) => c.group))];

  return (
    <div className="pb-2">
      <div className="mb-3 flex items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search shortcuts"
          aria-label="Search shortcuts"
          className="h-8 flex-1 rounded-md border border-border bg-surface px-2.5 text-[13px] outline-none focus:border-accent"
        />
        <Button
          icon={<RotateCcw size={14} />}
          onClick={async () => {
            const ok = await confirmDialog({ title: "Reset all shortcuts to their defaults?", confirmLabel: "Reset", danger: true });
            if (ok) updateSetting("keymap", {});
          }}
        >
          Reset all
        </Button>
      </div>
      {groups.map((g) => (
        <section key={g} className="mb-4">
          <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-subtle">{g}</h4>
          {list
            .filter((c) => c.group === g)
            .map((c) => {
              const keys = bindingsFor(c);
              const custom = !!keymap[c.id];
              return (
                <div key={c.id} className="flex items-center justify-between gap-3 border-b border-border py-1.5 text-[13px] last:border-b-0">
                  <span className="min-w-0 truncate">{c.label}</span>
                  <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                    {keys.map((k) => (
                      <span key={k} className={cx("group inline-flex items-center gap-0.5", (conflicts.get(k)?.length ?? 0) > 1 && "text-danger")}>
                        <Kbd>{displayKey(k)}</Kbd>
                        <button
                          type="button"
                          aria-label={`Remove ${k}`}
                          onClick={() => updateSetting("keymap", { ...keymap, [c.id]: keys.filter((x) => x !== k) })}
                          className="hidden rounded text-subtle hover:text-danger group-hover:inline"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                    {recording === c.id ? (
                      <span data-recording="1" className="rounded border border-accent bg-accent/10 px-2 py-0.5 text-[11.5px] text-accent">
                        Press keys… (Esc to cancel)
                      </span>
                    ) : (
                      <button type="button" onClick={() => setRecording(c.id)} className="rounded px-1.5 py-0.5 text-[11.5px] text-accent hover:bg-accent/10" aria-label={`Add shortcut for ${c.label}`}>
                        + Add
                      </button>
                    )}
                    {custom && (
                      <IconButton size="sm" label="Reset to default" onClick={() => { const next = { ...keymap }; delete next[c.id]; updateSetting("keymap", next); }}>
                        <RotateCcw size={12} />
                      </IconButton>
                    )}
                  </span>
                </div>
              );
            })}
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- about

function AboutSection() {
  return (
    <div className="text-[13px] leading-relaxed text-muted">
      <div className="flex items-center gap-3">
        <img src="/veyra-icon.png" alt="" className="h-12 w-12" />
        <div>
          <div className="font-display text-[18px] font-semibold text-text">VEYRA</div>
          <div className="text-[12px]">Version 0.2.0</div>
        </div>
      </div>
      <p className="mt-5">A private, offline document workspace: read, annotate, link, organise and sign PDFs, and think on an infinite canvas.</p>
      <h4 className="mb-1.5 mt-6 text-[11px] font-semibold uppercase tracking-wide text-subtle">Open-source components</h4>
      <ul className="space-y-1 text-[12.5px]">
        <li>PDF.js (Mozilla) — Apache License 2.0</li>
        <li>pdf-lib — MIT License</li>
        <li>perfect-freehand — MIT License</li>
        <li>Tauri — MIT / Apache License 2.0</li>
        <li>React — MIT License</li>
        <li>SQLite — Public domain</li>
        <li>Lucide icons — ISC License</li>
        <li>Tailwind CSS — MIT License</li>
      </ul>
    </div>
  );
}
