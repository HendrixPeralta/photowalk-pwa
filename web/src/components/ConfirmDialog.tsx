"use client";

import type { ReactNode } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { t } from "@/lib/i18n/core";
import { closeModal } from "@/state/ui";

/**
 * The redesign's question dialog: an icon and the question, what it means,
 * then Cancel and the answer side by side on the darker footer.
 */
export function ConfirmDialog({ icon, iconClass, title, children, confirm, danger = false, onConfirm }: {
  icon: SymbolName;
  iconClass: string;
  title: string;
  children: ReactNode;
  confirm: string;
  danger?: boolean;
  onConfirm: () => void;
}) {
  return (
    <div className="ds-dialog-body">
      <div className="ds-dialog-pad">
        <div className="ds-inline-sm">
          <MsIcon name={icon} className={iconClass} />
          <h2 className="ds-heading t-headline-md c-on-surface">{title}</h2>
        </div>
        {children}
      </div>
      <div className="ds-dialog-foot">
        <div className="ds-dialog-foot-2">
          <button type="button" className="ds-btn ds-btn-secondary" onClick={closeModal}>{t("Cancel")}</button>
          <button type="button" className={`ds-btn ${danger ? "ds-btn-danger" : "ds-btn-primary"}`} onClick={onConfirm}>{confirm}</button>
        </div>
      </div>
    </div>
  );
}
