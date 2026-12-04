// SVG rendering of annotations in page space, shared by the live overlay and image export.
import { renderToStaticMarkup } from "react-dom/server";
import type { Rect } from "../links";
import { arrowHead, inkPath, normRect, squigglePath, type Annotation } from "./model";

export interface RenderOptions {
  smoothing: number;
  pressure: boolean;
}

const DEFAULT_OPTS: RenderOptions = { smoothing: 0.5, pressure: true };

/** Wraps text to lines that fit `width` (approximate glyph widths). */
export function wrapText(text: string, width: number, fontSize: number): string[] {
  const maxChars = Math.max(1, Math.floor(width / (fontSize * 0.54)));
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    if (!para) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      if ((line + word).length > maxChars && line.trim()) {
        lines.push(line.trimEnd());
        line = word.trimStart();
      } else line += word;
      while (line.length > maxChars) {
        lines.push(line.slice(0, maxChars));
        line = line.slice(maxChars);
      }
    }
    lines.push(line);
  }
  return lines;
}

export function AnnotationShape({ a, opts = DEFAULT_OPTS }: { a: Annotation; opts?: RenderOptions }) {
  switch (a.type) {
    case "highlight":
      return (
        <g style={{ mixBlendMode: "multiply" }} opacity={a.opacity}>
          {a.rects.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={1} fill={a.color} />
          ))}
        </g>
      );
    case "underline":
    case "strike":
      return (
        <g opacity={a.opacity}>
          {a.rects.map((r, i) => {
            const y = a.type === "underline" ? r.y + r.h * 0.94 : r.y + r.h * 0.55;
            return (
              <line key={i} x1={r.x} x2={r.x + r.w} y1={y} y2={y} stroke={a.color} strokeWidth={Math.max(0.8, r.h * 0.07)} />
            );
          })}
        </g>
      );
    case "squiggly":
      return (
        <g opacity={a.opacity} fill="none" stroke={a.color} strokeWidth={Math.max(0.7, (a.rects[0]?.h ?? 10) * 0.05)}>
          {a.rects.map((r, i) => (
            <path key={i} d={squigglePath(r)} />
          ))}
        </g>
      );
    case "redact":
      return (
        <g>
          {a.rects.map((r, i) => (
            <g key={i}>
              <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="rgba(229,72,77,0.18)" />
              <rect
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                fill="none"
                stroke="#e5484d"
                strokeWidth={1}
                strokeDasharray="4 2"
              />
            </g>
          ))}
        </g>
      );
    case "ink":
      return a.highlighter ? (
        <path
          d={inkPath(a)}
          fill="none"
          stroke={a.color}
          strokeWidth={a.width}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={a.opacity}
          style={{ mixBlendMode: "multiply" }}
        />
      ) : (
        <path d={inkPath(a, opts.smoothing, opts.pressure)} fill={a.color} opacity={a.opacity} />
      );
    case "rect":
    case "ellipse": {
      const r = normRect(a.x1, a.y1, a.x2, a.y2);
      const common = {
        fill: a.fill ?? "none",
        stroke: a.color,
        strokeWidth: a.width,
        opacity: a.opacity,
      };
      return a.type === "rect" ? (
        <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={2} {...common} />
      ) : (
        <ellipse cx={r.x + r.w / 2} cy={r.y + r.h / 2} rx={r.w / 2} ry={r.h / 2} {...common} />
      );
    }
    case "line":
    case "arrow":
      return (
        <g stroke={a.color} strokeWidth={a.width} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={a.opacity}>
          <line x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} />
          {a.type === "arrow" && <path d={arrowHead(a.x1, a.y1, a.x2, a.y2, a.width)} />}
        </g>
      );
    case "text": {
      const lines = wrapText(a.text, a.w - 4, a.fontSize);
      return (
        <g opacity={a.opacity}>
          {a.background && <rect x={a.x} y={a.y} width={a.w} height={a.h} fill={a.background} rx={2} />}
          <text
            x={a.x + 2}
            y={a.y + 2}
            fill={a.color}
            fontSize={a.fontSize}
            fontWeight={a.bold ? 700 : 400}
            fontFamily="Segoe UI, Helvetica, Arial, sans-serif"
          >
            {lines.map((line, i) => (
              <tspan key={i} x={a.x + 2} dy={i === 0 ? a.fontSize : a.fontSize * 1.25} xmlSpace="preserve">
                {line || " "}
              </tspan>
            ))}
          </text>
        </g>
      );
    }
    case "note":
      return (
        <g transform={`translate(${a.x} ${a.y})`}>
          <path
            d="M2 2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H2a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"
            fill={a.color}
            stroke="rgba(0,0,0,0.35)"
            strokeWidth={0.8}
          />
          <path d="M5 7h10M5 10.5h7" stroke="rgba(0,0,0,0.45)" strokeWidth={1.2} strokeLinecap="round" />
        </g>
      );
    case "image":
      return (
        <image
          href={a.src}
          x={a.x}
          y={a.y}
          width={a.w}
          height={a.h}
          preserveAspectRatio="none"
          opacity={a.opacity}
        />
      );
  }
}

/** Standalone SVG markup of annotations, cropped to `box` (page points). */
export function annotationsSvg(anns: Annotation[], box: Rect, scale = 1, opts?: RenderOptions): string {
  const w = Math.max(1, Math.ceil(box.w * scale));
  const h = Math.max(1, Math.ceil(box.h * scale));
  return renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg" width={w} height={h} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}>
      {anns.map((a) => (
        <AnnotationShape key={a.id} a={a} opts={opts} />
      ))}
    </svg>,
  );
}

export async function svgToCanvas(svg: string, width: number, height: number, background?: string): Promise<HTMLCanvasElement> {
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext("2d")!;
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image export failed"))), type, quality),
  );
}
