import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentPropsWithRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  active?: boolean;
  size?: "sm" | "md";
};

/** Square toolbar button. `label` doubles as tooltip and accessible name. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, active, size = "md", className, children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-md text-muted transition-colors",
        "hover:bg-hover hover:text-text disabled:pointer-events-none disabled:opacity-35",
        size === "md" ? "h-8 w-8" : "h-7 w-7",
        active && "bg-accent/15 text-accent hover:bg-accent/20 hover:text-accent",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});

type ButtonProps = ComponentPropsWithRef<"button"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: ReactNode;
};

export function Button({ variant = "secondary", icon, className, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        "inline-flex h-8 items-center justify-center gap-2 rounded-md px-3 text-[13px] font-medium transition-colors",
        "disabled:pointer-events-none disabled:opacity-40",
        variant === "primary" && "bg-accent text-accent-fg hover:brightness-110",
        variant === "secondary" && "border border-border bg-elevated text-text hover:bg-hover",
        variant === "ghost" && "text-muted hover:bg-hover hover:text-text",
        variant === "danger" && "bg-danger text-white hover:brightness-110",
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

export function Divider({ vertical = true }: { vertical?: boolean }) {
  return vertical ? (
    <div className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />
  ) : (
    <div className="my-1 h-px bg-border" aria-hidden />
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
        checked ? "border-accent bg-accent" : "border-border-strong bg-surface-2",
      )}
    >
      <span
        className={cx(
          "inline-block h-3.5 w-3.5 rounded-full shadow-sm transition-transform",
          checked ? "translate-x-[18px] bg-white" : "translate-x-[2px] bg-muted",
        )}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string; icon?: ReactNode }>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[12.5px] transition-colors",
            value === o.value ? "bg-elevated text-text shadow-sm" : "text-muted hover:text-text",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-border bg-surface-2 px-1.5 py-px font-sans text-[11px] text-muted">
      {children}
    </kbd>
  );
}

// ---------------------------------------------------------------- menu

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
  onSelect: () => void;
}
export type MenuEntry = MenuItem | "divider" | { heading: string };

/** Dropdown menu anchored to a trigger element, rendered in a portal. */
export function Menu({
  trigger,
  items,
  align = "start",
}: {
  trigger: (props: { onClick: () => void; "aria-expanded": boolean; ref: Ref<HTMLButtonElement> }) => ReactNode;
  items: MenuEntry[];
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      {trigger({ onClick: () => setOpen((o) => !o), "aria-expanded": open, ref: triggerRef })}
      {open && (
        <MenuPopup
          anchor={triggerRef.current}
          items={items}
          align={align}
          onClose={() => {
            setOpen(false);
            triggerRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

export function MenuPopup({
  anchor,
  point,
  items,
  align = "start",
  onClose,
}: {
  anchor?: HTMLElement | null;
  point?: { x: number; y: number };
  items: MenuEntry[];
  align?: "start" | "end";
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left: number;
    let top: number;
    if (point) {
      left = point.x;
      top = point.y;
    } else if (anchor) {
      const r = anchor.getBoundingClientRect();
      left = align === "end" ? r.right - w : r.left;
      top = r.bottom + 4;
      if (top + h > window.innerHeight - 8) top = r.top - h - 4;
    } else {
      left = 0;
      top = 0;
    }
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
    setPos({ left, top });
    el.querySelector<HTMLButtonElement>("[role^=menuitem]:not([disabled])")?.focus();
  }, [anchor, point, align]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onClose);
    };
  }, [anchor, onClose]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]:not([disabled])") ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      buttons[(i + 1) % buttons.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
    }
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      onKeyDown={onKeyDown}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      className="anim-pop fixed z-[80] min-w-[210px] max-w-[320px] rounded-lg border border-border bg-elevated p-1 text-[13px] shadow-[var(--shadow)]"
    >
      {items.map((item, i) => {
        if (item === "divider") return <div key={i} className="my-1 h-px bg-border" />;
        if ("heading" in item)
          return (
            <div key={i} className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-subtle">
              {item.heading}
            </div>
          );
        return (
          <button
            key={i}
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-checked={item.checked}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
            className={cx(
              "flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left outline-none",
              "hover:bg-hover focus-visible:bg-hover focus:bg-hover disabled:opacity-40",
              item.danger ? "text-danger" : "text-text",
            )}
          >
            <span className="flex w-4 shrink-0 justify-center text-muted">
              {item.checked ? <Check size={15} className="text-accent" /> : item.icon}
            </span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.shortcut && <span className="text-[11.5px] text-subtle">{item.shortcut}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
