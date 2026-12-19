"use client";

import { useId, useState, type ReactNode } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { t } from "@/lib/i18n/core";
import { formatHours } from "@/lib/util";
import { CASUAL_MAX_HOURS } from "@/lib/walk";
import { closeModal, showToast } from "@/state/ui";

/**
 * The redesign's question dialog: an icon and the question, what it means,
 * then Cancel and the answer side by side on the darker footer.
 */
function ConfirmDialog({ icon, iconClass, title, children, confirm, danger = false, onConfirm }: {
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

/** The one gate between tapping Finish and the walk actually ending: finishing can't be undone. */
export function ConfirmCompleteModal({ onConfirm }: { onConfirm: () => void }) {
  return (
    <ConfirmDialog icon="check-circle" iconClass="c-secondary" title={t("Complete this walk?")} confirm={t("Finish Walk")} onConfirm={onConfirm}>
      <p className="ds-text t-body-md c-variant">{t("This ends the walk and saves your time. You can't undo this.")}</p>
    </ConfirmDialog>
  );
}

/** The trash button's check: a walk started by mistake goes without counting. */
export function ConfirmDiscardModal({ photos, onConfirm }: { photos: number; onConfirm: () => void }) {
  return (
    <ConfirmDialog icon="delete" iconClass="ds-icon-error" title={t("Discard this walk?")} confirm={t("Discard Walk")} danger onConfirm={onConfirm}>
      <p className="ds-text t-body-md c-variant">{t("It won't be logged: no walk number, streak, calendar day or reward time. You can't undo this.")}</p>
      {photos > 0 && (
        <p className="ds-text t-body-md c-variant">
          {t("Its {n} photos are deleted. Any you sent to the album or a room stay there.", { n: photos })}
        </p>
      )}
    </ConfirmDialog>
  );
}

/**
 * Asks before banking a long casual walk. An unconfirmed number would spend
 * into the reward budget, so the user says how long they were really out.
 */
export function ConfirmHoursModal({ measured, onConfirm }: { measured: number; onConfirm: (hours: number) => void }) {
  const [value, setValue] = useState(() => (Math.round(measured * 4) / 4).toFixed(2));
  const inputId = useId();

  const confirm = () => {
    const hours = Number(value);
    if (!Number.isFinite(hours) || hours < 0) { showToast(t("Enter how many hours to log.")); return; }
    onConfirm(hours);
  };

  return (
    <>
      <h3>{t("How long were you shooting?")}</h3>
      <p className="muted">
        {t("This walk has been open for about {hours}. Log the time you actually spent shooting.", { hours: formatHours(measured) })}
      </p>
      <div className="field-row hours-row">
        <label htmlFor={inputId}>{t("Hours to log")}</label>
        <input
          id={inputId}
          type="number"
          className="text-input hours-input"
          min={0}
          max={CASUAL_MAX_HOURS}
          step={0.25}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
      <div className="theme-actions">
        <button type="button" className="btn btn-accent btn-block" onClick={confirm}>{t("Log it & finish")}</button>
      </div>
    </>
  );
}
