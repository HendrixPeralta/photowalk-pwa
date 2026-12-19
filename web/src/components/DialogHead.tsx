"use client";

import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { t } from "@/lib/i18n/core";
import { closeModal } from "@/state/ui";

/**
 * The title bar of the redesign's dialogs (opened with `bare`): an amber icon
 * by the title, and the close button on the right.
 */
export function DialogHead({ icon, title, titleClass }: { icon: SymbolName; title: string; titleClass?: string }) {
  return (
    <header className="ds-dialog-head">
      <div className="ds-inline-sm">
        <MsIcon name={icon} className="c-secondary" />
        <h2 className={`ds-heading t-headline-md c-on-surface${titleClass ? ` ${titleClass}` : ""}`}>{title}</h2>
      </div>
      <button type="button" className="ds-btn ds-btn-secondary ds-btn-icon ds-dialog-close" aria-label={t("Close")} onClick={closeModal}>
        <MsIcon name="close" />
      </button>
    </header>
  );
}
