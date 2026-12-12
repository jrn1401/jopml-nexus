// Kleine UI-Bausteine im Nexus-Design: Knöpfe, Dialog, Menü, Hinweise (Toasts).
import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export function IconButton({ label, active, children, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active ?? undefined} className={`ds-icon-btn${active ? " is-active" : ""} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Button({ variant = "default", children, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" | "ghost" | "danger" }) {
  return <button type="button" className={`ds-btn ds-btn-${variant} ${className}`} {...rest}>{children}</button>;
}

export function Modal({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input, textarea, select, button:not(.ds-modal-close)");
    (first ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); prev?.focus?.(); };
  }, [onClose]);
  return createPortal(
    <div className="ds-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`ds-modal${wide ? " is-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <header className="ds-modal-head">
          <h2>{title}</h2>
          <IconButton label="Schließen" className="ds-modal-close" onClick={onClose}><X size={18} /></IconButton>
        </header>
        <div className="ds-modal-body">{children}</div>
        {footer ? <footer className="ds-modal-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

export interface MenuItem { label: string; icon?: ReactNode; onSelect: () => void; hint?: string; danger?: boolean; disabled?: boolean; }
export function Menu({ trigger, items, align = "right" }: { trigger: (open: () => void, isOpen: boolean) => ReactNode; items: (MenuItem | "sep")[]; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", key);
    ref.current?.querySelector<HTMLElement>(".ds-menu-item")?.focus();
    return () => { window.removeEventListener("pointerdown", close, true); window.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="ds-menu-wrap" ref={ref}>
      {trigger(() => setOpen((o) => !o), open)}
      {open ? (
        <div className={`ds-menu ds-menu-${align}`} role="menu" onKeyDown={(e) => {
          const items = [...(ref.current?.querySelectorAll<HTMLElement>(".ds-menu-item:not([disabled])") ?? [])];
          const i = items.indexOf(document.activeElement as HTMLElement);
          if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
          if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
        }}>
          {items.map((it, i) => it === "sep" ? <div key={i} className="ds-menu-sep" role="separator" /> : (
            <button key={i} type="button" role="menuitem" className={`ds-menu-item${it.danger ? " is-danger" : ""}`} disabled={it.disabled} onClick={() => { setOpen(false); it.onSelect(); }}>
              <span className="ds-menu-icon">{it.icon}</span><span className="ds-menu-label">{it.label}</span>{it.hint ? <kbd>{it.hint}</kbd> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Toasts
type Toast = { id: number; text: string; kind: "info" | "ok" | "err"; action?: { label: string; run: () => void } };
let toastId = 0;
const toastListeners = new Set<(t: Toast[]) => void>();
let toasts: Toast[] = [];
export function toast(text: string, kind: Toast["kind"] = "info", action?: Toast["action"], ms = 4200) {
  const t: Toast = { id: ++toastId, text, kind, action };
  toasts = [...toasts.slice(-3), t];
  toastListeners.forEach((l) => l(toasts));
  setTimeout(() => { toasts = toasts.filter((x) => x.id !== t.id); toastListeners.forEach((l) => l(toasts)); }, kind === "err" ? Math.max(ms, 7000) : ms);
}
export const toastError = (e: unknown, prefix = "") => toast(`${prefix}${e instanceof Error ? e.message : String(e)}`, "err");
export function Toaster() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => { toastListeners.add(setList); return () => { toastListeners.delete(setList); }; }, []);
  return createPortal(
    <div className="ds-toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`ds-toast is-${t.kind}`}>
          <span>{t.text}</span>
          {t.action ? <button type="button" onClick={t.action.run}>{t.action.label}</button> : null}
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="ds-field"><span className="ds-field-label">{label}</span>{children}{hint ? <span className="ds-field-hint">{hint}</span> : null}</label>;
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="ds-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? "is-on" : ""} onClick={() => onChange(o.value)} title={o.label}>
          {o.icon}{o.icon ? <span className="sr-only">{o.label}</span> : o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="ds-switch">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="ds-switch-track" aria-hidden="true" />
      <span>{label}</span>
    </label>
  );
}

export function fmtAgo(iso: string | undefined | null): string {
  if (!iso) return "";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return "gerade eben";
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
  if (s < 86400 * 7) return `vor ${Math.round(s / 86400)} Tg.`;
  return new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}
