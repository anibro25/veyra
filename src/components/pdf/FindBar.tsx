import { useEffect, useRef } from "react";
import { CaseSensitive, ChevronDown, ChevronUp, Highlighter, WholeWord, X } from "lucide-react";
import { IconButton } from "../ui/controls";

export interface FindOptions {
  query: string;
  caseSensitive: boolean;
  entireWord: boolean;
  highlightAll: boolean;
}

export interface FindStatus {
  current: number;
  total: number;
  pending: boolean;
  notFound: boolean;
  wrapped: "top" | "bottom" | null;
}

export function FindBar({
  options,
  status,
  focusSignal,
  onChange,
  onStep,
  onClose,
}: {
  options: FindOptions;
  status: FindStatus;
  focusSignal: number;
  onChange: (next: FindOptions) => void;
  onStep: (previous: boolean) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);

  let label = "";
  if (options.query) {
    if (status.pending && status.total === 0) label = "Searching…";
    else if (status.notFound) label = "No matches";
    else if (status.total > 0) label = `${status.current} of ${status.total}`;
  }

  return (
    <div
      role="search"
      className="anim-pop absolute right-4 top-3 z-20 flex items-center gap-1 rounded-lg border border-border bg-elevated p-1 pl-2.5 shadow-[var(--shadow)]"
    >
      <input
        ref={inputRef}
        value={options.query}
        onChange={(e) => onChange({ ...options, query: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onStep(e.shiftKey);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        placeholder="Find in document"
        aria-label="Find in document"
        spellCheck={false}
        className="h-7 w-56 bg-transparent text-[13px] outline-none placeholder:text-subtle"
      />
      <span
        className={`min-w-[74px] text-right text-[12px] ${status.notFound && options.query ? "text-danger" : "text-subtle"}`}
        aria-live="polite"
      >
        {label}
      </span>
      <div className="mx-1 h-5 w-px bg-border" />
      <IconButton
        size="sm"
        label="Match case"
        active={options.caseSensitive}
        onClick={() => onChange({ ...options, caseSensitive: !options.caseSensitive })}
      >
        <CaseSensitive size={16} />
      </IconButton>
      <IconButton
        size="sm"
        label="Whole words"
        active={options.entireWord}
        onClick={() => onChange({ ...options, entireWord: !options.entireWord })}
      >
        <WholeWord size={16} />
      </IconButton>
      <IconButton
        size="sm"
        label="Highlight all matches"
        active={options.highlightAll}
        onClick={() => onChange({ ...options, highlightAll: !options.highlightAll })}
      >
        <Highlighter size={15} />
      </IconButton>
      <div className="mx-1 h-5 w-px bg-border" />
      <IconButton size="sm" label="Previous match (Shift+Enter)" disabled={!options.query} onClick={() => onStep(true)}>
        <ChevronUp size={16} />
      </IconButton>
      <IconButton size="sm" label="Next match (Enter)" disabled={!options.query} onClick={() => onStep(false)}>
        <ChevronDown size={16} />
      </IconButton>
      <IconButton size="sm" label="Close (Esc)" onClick={onClose}>
        <X size={15} />
      </IconButton>
    </div>
  );
}
