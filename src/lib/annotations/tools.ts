// Default styles per tool, overridable (and remembered) in settings.toolStyles.
import { updateSetting, useApp } from "../../store/app";
import type { ToolStyle } from "../types";
import type { ToolId } from "./model";

const DEFAULTS: Partial<Record<ToolId, ToolStyle>> = {
  pen: { color: "#1f2430", width: 2.2, opacity: 1 },
  highlighter: { color: "#ffe066", width: 14, opacity: 0.45 },
  highlight: { color: "#ffe066", width: 1, opacity: 0.45 },
  underline: { color: "#2f6fed", width: 1, opacity: 1 },
  strike: { color: "#e5484d", width: 1, opacity: 1 },
  squiggly: { color: "#30a46c", width: 1, opacity: 1 },
  rect: { color: "#e5484d", width: 2, opacity: 1 },
  ellipse: { color: "#e5484d", width: 2, opacity: 1 },
  line: { color: "#e5484d", width: 2, opacity: 1 },
  arrow: { color: "#e5484d", width: 2, opacity: 1 },
  text: { color: "#1f2430", width: 12, opacity: 1 },
  note: { color: "#ffd43b", width: 1, opacity: 1 },
};

/** Shapes share one remembered style so switching between them keeps the colour. */
const shared = (tool: ToolId): ToolId => (tool === "ellipse" || tool === "line" || tool === "arrow" ? "rect" : tool);

export function styleFor(tool: ToolId): ToolStyle {
  const saved = useApp.getState().settings.toolStyles[shared(tool)];
  return { ...(DEFAULTS[shared(tool)] ?? { color: "#1f2430", width: 2, opacity: 1 }), ...saved };
}

export function setToolStyle(tool: ToolId, patch: Partial<ToolStyle>) {
  const key = shared(tool);
  const styles = useApp.getState().settings.toolStyles;
  updateSetting("toolStyles", { ...styles, [key]: { ...styleFor(tool), ...patch } });
}

export function usesHighlightPalette(tool: ToolId) {
  return tool === "highlight" || tool === "highlighter";
}

export const TOOL_LABELS: Record<ToolId, string> = {
  select: "Select",
  hand: "Hand",
  highlight: "Highlight text",
  underline: "Underline text",
  strike: "Strikethrough text",
  squiggly: "Squiggly underline",
  pen: "Pen",
  highlighter: "Highlighter",
  eraser: "Eraser",
  lasso: "Lasso select",
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  arrow: "Arrow",
  text: "Text box",
  note: "Sticky note",
  snip: "Crop / capture area",
  redact: "Mark for redaction",
  place: "Place",
};
