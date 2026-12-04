/** Built-in wallpapers are pure CSS gradients (no bundled photos). */
export const WALLPAPER_PRESETS: Record<string, { label: string; css: string }> = {
  "preset:dusk": {
    label: "Dusk",
    css: "radial-gradient(1200px 700px at 75% 20%, #f08c5a66, transparent 60%), radial-gradient(900px 600px at 20% 80%, #5b3d8a88, transparent 60%), linear-gradient(160deg, #1d2240, #3b2a4f 45%, #a35a4f 100%)",
  },
  "preset:aurora": {
    label: "Aurora",
    css: "radial-gradient(1000px 600px at 20% 10%, #2fd3a755, transparent 60%), radial-gradient(1100px 700px at 85% 30%, #5b8cff55, transparent 60%), linear-gradient(180deg, #071422, #0c2235 55%, #0a1a22)",
  },
  "preset:forest": {
    label: "Forest",
    css: "radial-gradient(900px 600px at 70% 15%, #f3b56b55, transparent 60%), linear-gradient(175deg, #10231c, #1d3a2c 50%, #29473a 75%, #10231c)",
  },
  "preset:slate": {
    label: "Slate",
    css: "radial-gradient(1000px 700px at 80% 0%, #8aa0c855, transparent 60%), linear-gradient(160deg, #1a1f29, #2b3343 60%, #1a1f29)",
  },
  "preset:paper": {
    label: "Paper",
    css: "radial-gradient(900px 600px at 20% 10%, #ffe7c299, transparent 60%), linear-gradient(170deg, #f4efe6, #e8e2d6 60%, #ddd5c6)",
  },
};
