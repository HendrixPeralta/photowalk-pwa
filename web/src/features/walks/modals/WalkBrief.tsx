"use client";

import { useId, useState } from "react";
import { DialogHead } from "@/components/DialogHead";
import { beginGroupShooting } from "@/features/partners/groupWalk";
import { t } from "@/lib/i18n/core";
import { durationOptions } from "@/lib/walk";
import { useAppStore } from "@/state/appStore";
import { closeModal } from "@/state/ui";
import { beginShooting, openThemePicker, setGuidedDuration } from "../actions";
import { ChallengeList } from "../ChallengeList";
import { challengesFor, useWalkTheme } from "../walkUi";

/**
 * The walk brief: what you are shooting and what to try. Before shooting
 * starts this is also where the theme gets settled (change it, or build one)
 * and a guided walk's length is picked. Once the clock is running it reopens
 * as a read-only recap, with live checkboxes.
 */
export function WalkBriefModal() {
  const walk = useAppStore((s) => s.activeWalk);
  const theme = useWalkTheme();
  const lengthId = useId();
  const [busy, setBusy] = useState(false);
  if (!walk || !theme) return null;

  const preShooting = !walk.startedAt;
  const guided = walk.mode === "guided";
  const challenges = challengesFor(theme, walk);
  const group = walk.group;

  const start = async () => {
    if (!preShooting) { closeModal(); return; }
    if (!group) { beginShooting(); closeModal(); return; }
    // A group walk starts once the room has it, on the room's clock.
    setBusy(true);
    const started = await beginGroupShooting();
    setBusy(false);
    if (started) closeModal();
  };

  return (
    <div className="ds-dialog-body">
      <DialogHead icon={group ? "groups" : guided ? "timer" : "directions-walk"} title={theme.title} titleClass="walk-brief-title" />
      <div className="ds-dialog-pad">
        <p className="ds-text t-body-md c-variant">{theme.brief}</p>
        {/* Changing the length mid-walk would disagree with the nudges already planned. */}
        {preShooting && guided && (
          <div className="ds-row walk-brief-length">
            <label htmlFor={lengthId} className="t-label-lg c-on-surface">{t("Walk length")}</label>
            <select id={lengthId} className="ds-input ds-select" data-track="walk.duration" value={walk.durationMin ?? undefined} onChange={(e) => setGuidedDuration(Number(e.target.value))}>
              {durationOptions().map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </div>
        )}
      </div>

      {group && preShooting && (
        <p className="ds-notice t-body-sm walk-brief-group">
          {t("Group walk for room {code}. Everyone who joins gets this theme, these mini-challenges and the same clock.", { code: group.code })}
        </p>
      )}

      {challenges.length > 0 && (
        <div className="ds-dialog-pad walk-brief-challenges">
          <h3 className="ds-heading t-label-sm c-variant ds-caps">{t("Mini-challenges")}</h3>
          <ChallengeList challenges={challenges} />
        </div>
      )}

      <footer className="ds-dialog-foot">
        <div className={preShooting ? "ds-dialog-foot-2" : "ds-col"}>
          {preShooting && (
            <button type="button" className="ds-btn ds-btn-secondary" data-track="walk.change-theme" onClick={openThemePicker}>
              {t("Change Theme")}
            </button>
          )}
          <button type="button" className="ds-btn ds-btn-primary" disabled={busy} onClick={() => void start()}>
            {group && preShooting ? t("Start group walk") : t("Start shooting")}
          </button>
        </div>
      </footer>
    </div>
  );
}
