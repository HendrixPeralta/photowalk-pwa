"use client";

// Press and hold one of my comments: the screen blurs behind it, the comment
// lifts where it was, and a small menu opens under it (over it, when there's
// no room below) with Delete. A tap outside or Escape puts it away. A right
// click, or the keyboard's menu key on the focused comment, opens it too.

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MsIcon } from "@/components/icons/MsIcon";
import { t } from "@/lib/i18n/core";

const HOLD_MS = 450;
/** A finger that drifts further than this is scrolling, not holding. */
const SLOP_PX = 10;
const GAP_PX = 12;

/** Press-and-hold on touch, plus the context menu for mouse and keyboard. */
export function useLongPress(onHold: (el: HTMLElement) => void, enabled: boolean) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };
  useEffect(() => cancel, []);
  if (!enabled) return {};
  return {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse" || (e.target as Element).closest("button, a")) return;
      const el = e.currentTarget;
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => {
        cancel();
        navigator.vibrate?.(10);
        onHold(el);
      }, HOLD_MS);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > SLOP_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
      // Phones fire this on a long press too; the timer has it covered there.
      e.preventDefault();
      if (timer.current === null) onHold(e.currentTarget);
    },
  };
}

/** The lifted comment and its menu, over a blurred screen. */
export function CommentMenu({ anchor, children, onDelete, onClose }: {
  /** The comment as it sits in the thread, for where to lift it. */
  anchor: HTMLElement;
  /** The comment, drawn again on top of the blur. */
  children: ReactNode;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [rect] = useState(() => anchor.getBoundingClientRect());
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuTop, setMenuTop] = useState<number | null>(null);

  // Under the comment when it fits, else over it.
  useLayoutEffect(() => {
    const h = menuRef.current?.offsetHeight ?? 0;
    const below = rect.bottom + GAP_PX;
    setMenuTop(below + h <= window.innerHeight - GAP_PX ? below : Math.max(GAP_PX, rect.top - GAP_PX - h));
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [rect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="comment-menu-layer" onClick={onClose}>
      <div
        className="comment-menu-lifted"
        style={{ top: rect.top, left: rect.left, width: rect.width }}
        aria-hidden="true"
      >
        {children}
      </div>
      <div
        ref={menuRef}
        className="comment-menu"
        role="menu"
        aria-label={t("Comment")}
        style={{ top: menuTop ?? rect.bottom + GAP_PX, left: Math.max(GAP_PX, rect.left + 8), visibility: menuTop === null ? "hidden" : undefined }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" role="menuitem" className="comment-menu-item danger" data-track="room.delete-comment" onClick={onDelete}>
          <MsIcon name="delete" />
          <span>{t("Delete")}</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
