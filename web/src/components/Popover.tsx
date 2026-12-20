"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * A menu hanging off its button. Closes on Escape (handing focus back to the
 * button) or on a press anywhere outside it.
 */
export function Popover({ open, onClose, anchor, menuClassName, children }: {
  open: boolean;
  onClose: () => void;
  anchor: ReactNode;
  /** Extra classes for the menu, on top of the shared filter-menu look. */
  menuClassName?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The menu's Escape, not the pop-up's or screen's underneath.
      e.preventDefault();
      onClose();
      ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <div className="filter-pop" ref={ref}>
      {anchor}
      {open && <div className={`filter-menu${menuClassName ? ` ${menuClassName}` : ""}`} role="menu">{children}</div>}
    </div>
  );
}
