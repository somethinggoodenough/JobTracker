"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";

/** Right-hand panel over the page. Closes on Escape, backdrop click or the close button. */
export function Drawer({ open, onClose, title, width = "max-w-2xl", children }: {
  open: boolean; onClose: () => void; title: string; width?: string; children: ReactNode;
}) {
  const { t } = useLanguage();
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close.current(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return <div className="fixed inset-0 z-50 flex justify-end bg-radar-overlay/30 backdrop-blur-[2px]" onMouseDown={onClose}>
    <section ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onMouseDown={event => event.stopPropagation()}
      className={`h-full w-full ${width} overflow-y-auto bg-radar-paper p-5 shadow-2xl outline-none sm:p-7`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label={t("关闭 {0}", title)} className="round-button"><X size={18} /></button>
      </div>
      {children}
    </section>
  </div>;
}
