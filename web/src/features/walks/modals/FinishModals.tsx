"use client";

import { useId, useState } from "react";
import { t } from "@/lib/i18n/core";
import { formatHours } from "@/lib/util";
import { CASUAL_MAX_HOURS } from "@/lib/walk";
import { closeModal, showToast } from "@/state/ui";

/** Cancel / OK, for the two ways off a walk that can't be undone. */
function ConfirmActions({ onConfirm }: { onConfirm: () => void }) {
  return (
    <div className="theme-actions theme-actions-row">
      <button type="button" className="btn btn-ghost" onClick={closeModal}>{t("Cancel")}</button>
      <button type="button" className="btn btn-danger-solid" onClick={onConfirm}>{t("OK")}</button>
    </div>
  );
}

/** The one gate between tapping Finish and the walk actually ending: finishing can't be undone. */
export function ConfirmCompleteModal({ onConfirm }: { onConfirm: () => void }) {
  return (
    <>
      <h3>{t("Complete this walk?")}</h3>
      <p className="muted">{t("This ends the walk and saves your time. You can't undo this.")}</p>
      <ConfirmActions onConfirm={onConfirm} />
    </>
  );
}

/** The trash button's check: a walk started by mistake goes without counting. */
export function ConfirmDiscardModal({ photos, onConfirm }: { photos: number; onConfirm: () => void }) {
  return (
    <>
      <h3>{t("Discard this walk?")}</h3>
      <p className="muted">{t("It won't be logged: no walk number, streak, calendar day or reward time. You can't undo this.")}</p>
      {photos > 0 && (
        <p className="muted">
          {t("Its {n} photos are deleted. Any you sent to the album or a room stay there.", { n: photos })}
        </p>
      )}
      <ConfirmActions onConfirm={onConfirm} />
    </>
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
