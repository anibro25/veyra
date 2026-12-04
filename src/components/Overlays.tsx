import { useEffect, useRef, useState } from "react";
import { CircleCheck, Info, TriangleAlert, Upload, X } from "lucide-react";
import { closeDialog, dismissToast, useApp } from "../store/app";
import { Button, cx } from "./ui/controls";

/** Modal used for confirmations and short text prompts (e.g. PDF passwords). */
export function DialogHost() {
  const dialog = useApp((s) => s.dialog);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!dialog) return;
    setValue(dialog.defaultValue ?? "");
    requestAnimationFrame(() => {
      if (dialog.kind === "prompt") {
        inputRef.current?.focus();
        inputRef.current?.select();
      } else {
        confirmRef.current?.focus();
      }
    });
  }, [dialog]);

  if (!dialog) return null;
  const cancel = () => closeDialog(dialog.kind === "prompt" ? null : false);
  const submit = () => closeDialog(dialog.kind === "prompt" ? value : true);

  return (
    <div
      className="anim-fade fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-6"
      onMouseDown={(e) => e.target === e.currentTarget && cancel()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="veyra-dialog-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            cancel();
          }
        }}
        className="anim-pop w-full max-w-[420px] rounded-xl border border-border bg-elevated p-5 shadow-[var(--shadow)]"
      >
        <h2 id="veyra-dialog-title" className="font-display text-[15px] font-semibold">
          {dialog.title}
        </h2>
        {dialog.message && <p className="mt-2 text-[13px] leading-relaxed text-muted">{dialog.message}</p>}
        {dialog.detail && (
          <p
            data-selectable
            className="mt-3 break-all rounded-md border border-border bg-surface-2 px-3 py-2 font-mono text-[12px] text-text"
          >
            {dialog.detail}
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {dialog.kind === "prompt" && (
            <input
              ref={inputRef}
              type={dialog.inputType ?? "text"}
              value={value}
              placeholder={dialog.placeholder}
              onChange={(e) => setValue(e.target.value)}
              className="mt-4 h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] outline-none focus:border-accent"
              autoComplete="off"
              spellCheck={false}
            />
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={cancel}>
              {dialog.cancelLabel ?? "Cancel"}
            </Button>
            {dialog.alternateLabel && (
              <Button variant="secondary" onClick={() => closeDialog("alternate")}>
                {dialog.alternateLabel}
              </Button>
            )}
            <Button ref={confirmRef} type="submit" variant={dialog.danger ? "danger" : "primary"}>
              {dialog.confirmLabel ?? "OK"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[95] flex -translate-x-1/2 flex-col items-center gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === "error" ? "alert" : "status"}
          className="anim-pop pointer-events-auto flex max-w-[560px] items-start gap-2.5 rounded-lg border border-border bg-elevated px-3.5 py-2.5 text-[13px] shadow-[var(--shadow)]"
        >
          {t.tone === "error" ? (
            <TriangleAlert size={16} className="mt-px shrink-0 text-danger" />
          ) : t.tone === "success" ? (
            <CircleCheck size={16} className="mt-px shrink-0 text-accent" />
          ) : (
            <Info size={16} className="mt-px shrink-0 text-muted" />
          )}
          <span className="leading-snug">{t.message}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                t.action?.run();
                dismissToast(t.id);
              }}
              className="ml-1 shrink-0 rounded-md px-2 py-0.5 text-[12.5px] font-medium text-accent hover:bg-accent/10"
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismissToast(t.id)}
            className="-mr-1 ml-1 rounded p-0.5 text-subtle hover:text-text"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function DropOverlay() {
  const active = useApp((s) => s.dropActive);
  if (!active) return null;
  return (
    <div className="anim-fade pointer-events-none fixed inset-0 z-[85] flex items-center justify-center bg-bg/70 p-8">
      <div className={cx("flex h-full w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-accent/70 bg-accent/5")}>
        <Upload size={34} className="text-accent" />
        <p className="font-display text-lg font-semibold">Drop to open</p>
        <p className="text-[13px] text-muted">PDF files, folders containing PDFs, or images to convert</p>
      </div>
    </div>
  );
}
