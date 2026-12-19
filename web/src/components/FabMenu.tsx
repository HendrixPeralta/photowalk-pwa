"use client";

import { useEffect, useId, useState } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { t } from "@/lib/i18n/core";

export interface FabOption {
  key: string;
  icon: SymbolName;
  label: string;
  /** One short line under the label saying what the option does. */
  hint?: string;
  /** "aside" options sit in a darker band after the main ones, with a plain icon. */
  group?: "main" | "aside";
  disabled?: boolean;
  /** Runs on tap. `close` folds the menu; an option doing slow work can call it when done. */
  onSelect: (close: () => void) => void;
}

/**
 * The floating + button in the corner, as on Walks and My Themes: tapping it
 * opens a titled list of options above it (the + turns into an x), and a tap
 * outside, the close button or Escape folds it again.
  * `track` names the menu for usage counts: each option is noted as "track:key".
 */
export function FabMenu({ label, title, track, options }: { label: string; title: string; track: string; options: FabOption[] }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const close = () => setOpen(false);
  const groups = (["main", "aside"] as const)
    .map((group) => ({ group, options: options.filter((o) => (o.group ?? "main") === group) }))
    .filter((g) => g.options.length > 0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {open && <div className="walk-fab-backdrop" onClick={close} />}

      <div className="walk-fab-wrap">
        {open && (
          <div className="walk-fab-menu" id={menuId} role="group" aria-labelledby={`${menuId}-title`}>
            <div className="walk-fab-head">
              <h2 id={`${menuId}-title`} className="t-title-md">{title}</h2>
              <button type="button" className="walk-fab-close" aria-label={t("Close")} onClick={close}>
                <MsIcon name="close" />
              </button>
            </div>
            {groups.map(({ group, options }) => (
              <div key={group} className={`walk-fab-group ${group}`}>
                {options.map((option) => {
                  const id = `${menuId}-${option.key}`;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      className="walk-fab-option"
                      disabled={option.disabled}
                      aria-labelledby={id}
                      aria-describedby={option.hint ? `${id}-hint` : undefined}
                      data-track={`${track}:${option.key}`}
                      onClick={() => option.onSelect(close)}
                    >
                      <MsIcon name={option.icon} className="walk-fab-option-icon" />
                      <span className="walk-fab-option-text">
                        <strong id={id}>{option.label}</strong>
                        {option.hint && <span id={`${id}-hint`}>{option.hint}</span>}
                      </span>
                      <MsIcon name="chevron-right" className="walk-fab-option-chevron" />
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          className={`walk-fab${open ? " open" : ""}`}
          aria-label={label}
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((o) => !o)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </>
  );
}
