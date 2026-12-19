"use client";

import { useId, useState } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import { t } from "@/lib/i18n/core";
import { earnedHours } from "@/lib/rewards";
import { totalActivityHours } from "@/lib/stats";
import { clamp, formatDate, formatHours } from "@/lib/util";
import { useAppStore } from "@/state/appStore";
import { closeModal } from "@/state/ui";
import { addReward, removeReward } from "./actions";

/** Quick picks for the target, beside the hours field. */
const PRESET_HOURS = [2, 5, 10];

/**
 * Hour rewards, as one card split by hairlines: the title and Close, the
 * form for a new reward (name, target hours with quick picks, Set Reward),
 * the rewards still being earned with their progress, then the claimed ones.
 * Opened bare: it brings its own header.
 */
export function ManageRewardsModal() {
  const rewards = useAppStore((s) => s.rewards);
  const total = useAppStore((s) => totalActivityHours(s.activityLog));
  const [title, setTitle] = useState("");
  const [hours, setHours] = useState("");
  const titleId = useId();
  const hoursId = useId();

  const submit = () => {
    if (addReward(title, Number(hours))) {
      setTitle("");
      setHours("");
    }
  };

  const active = rewards.filter((r) => !r.claimedAt);
  const claimed = rewards.filter((r) => r.claimedAt).sort((a, b) => b.claimedAt! - a.claimedAt!);

  return (
    <div className="ds-dialog-body rw">
      <header className="rw-head">
        <div className="ds-inline-sm">
          <MsIcon name="emoji-events" className="c-secondary" />
          <h2 className="ds-heading t-headline-md c-on-surface">{t("Hour rewards")}</h2>
        </div>
        <button type="button" className="ds-btn ds-btn-secondary ds-btn-icon ds-dialog-close" aria-label={t("Close")} onClick={closeModal}>
          <MsIcon name="close" />
        </button>
      </header>

      <section className="rw-section">
        <p className="ds-text t-body-sm c-variant">{t("Pick a treat and set how many hours of shooting it costs. Every hour you shoot counts toward it.")}</p>
        <form className="rw-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <div className="rw-field">
            <label className="t-label-sm t-caps c-variant" htmlFor={titleId}>{t("Reward")}</label>
            <input
              id={titleId}
              type="text"
              className="ds-input t-body-md"
              placeholder={t("e.g. New camera strap")}
              maxLength={60}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="rw-field">
            <label className="t-label-sm t-caps c-variant" htmlFor={hoursId}>{t("Target hours")}</label>
            <div className="rw-hours">
              <div className="rw-hours-input">
                <input
                  id={hoursId}
                  type="number"
                  className="ds-input t-label-lg t-mono t-num"
                  placeholder="3"
                  min={0.5}
                  step={0.5}
                  inputMode="decimal"
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                />
                <span className="rw-hours-unit t-label-sm t-mono c-variant" aria-hidden="true">{t("hrs")}</span>
              </div>
              {PRESET_HOURS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`ds-btn ds-btn-secondary rw-preset t-mono t-num${Number(hours) === n ? " active" : ""}`}
                  aria-label={t("{n} hours", { n })}
                  aria-pressed={Number(hours) === n}
                  onClick={() => setHours(String(n))}
                >
                  {formatHours(n)}
                </button>
              ))}
            </div>
          </div>
          <button type="submit" className="ds-btn ds-btn-primary">
            <MsIcon name="add" />
            <span>{t("Set Reward")}</span>
          </button>
        </form>
      </section>

      <section className="rw-section">
        <div className="ds-row ds-row-sm">
          <span className="t-label-sm t-caps c-variant">{t("Active rewards")}</span>
          <span className="t-label-sm t-mono t-num c-variant">{t("{n} active", { n: active.length })}</span>
        </div>
        {active.length ? (
          <ul className="rw-list">
            {active.map((r) => {
              const earned = earnedHours(r, total);
              const done = earned >= r.targetHours;
              return (
                <li key={r.id} className={`rw-item${done ? " ready" : ""}`}>
                  <div className="ds-row ds-row-sm">
                    <span className="rw-title t-title-md c-on-surface">{r.title}</span>
                    <span className="t-label-sm t-mono t-num c-secondary">{formatHours(Math.min(earned, r.targetHours))} / {formatHours(r.targetHours)}</span>
                  </div>
                  <div
                    className="ds-track"
                    role="progressbar"
                    aria-label={r.title}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(clamp((earned / r.targetHours) * 100, 0, 100))}
                  >
                    <div className="ds-track-fill" style={{ width: `${clamp((earned / r.targetHours) * 100, 0, 100)}%` }} />
                  </div>
                  <div className="ds-row ds-row-sm">
                    <span className={`t-body-sm t-num ${done ? "c-secondary" : "c-variant"}`}>
                      {done
                        ? t("Earned! Claim it from the Reward progress card above.")
                        : t("{hours} of shooting to go", { hours: formatHours(r.targetHours - earned) })}
                    </span>
                    <RemoveButton id={r.id} title={r.title} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="ds-text t-body-sm c-variant">{t("No rewards yet. Try “New 35mm lens” for 20 hours.")}</p>
        )}
      </section>

      {claimed.length > 0 && (
        <section className="rw-section">
          <span className="t-label-sm t-caps c-variant">{t("Claimed")}</span>
          <ul className="rw-list">
            {claimed.map((r) => (
              <li key={r.id} className="rw-item claimed">
                <div className="ds-row ds-row-sm">
                  <span className="rw-title ds-inline-sm t-label-lg c-on-surface">
                    <MsIcon name="check-circle" className="c-secondary" />
                    {r.title}
                  </span>
                  <RemoveButton id={r.id} title={r.title} />
                </div>
                <span className="t-body-sm t-mono t-num c-variant">{formatHours(r.targetHours)} · {formatDate(r.claimedAt!)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function RemoveButton({ id, title }: { id: string; title: string }) {
  return (
    <button
      type="button"
      className="ds-btn ds-btn-danger ds-btn-sm rw-remove t-body-sm"
      aria-label={t("Remove {title}", { title })}
      onClick={() => removeReward(id)}
    >
      <MsIcon name="delete" />
      <span>{t("Remove")}</span>
    </button>
  );
}
