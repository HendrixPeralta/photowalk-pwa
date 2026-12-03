"use client";

import { useId, useState } from "react";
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
    <>
      <h3 className="walk-brief-title">{theme.title}</h3>
      <p className="muted">{theme.brief}</p>
      {group && preShooting && (
        <p className="banner walk-brief-group">
          {t("Group walk for room {code}. Everyone who joins gets this theme, these mini-challenges and the same clock.", { code: group.code })}
        </p>
      )}

      {/* Changing the length mid-walk would disagree with the nudges already planned. */}
      {preShooting && guided && (
        <div className="field-row" style={{ marginTop: 8 }}>
          <label htmlFor={lengthId}>{t("Walk length")}</label>
          <select id={lengthId} value={walk.durationMin ?? undefined} onChange={(e) => setGuidedDuration(Number(e.target.value))}>
            {durationOptions().map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        </div>
      )}

      {challenges.length > 0 && (
        <>
          <h4 className="subsection-title">{t("Mini-challenges")}</h4>
          <ChallengeList challenges={challenges} />
        </>
      )}

      <div className="theme-actions theme-actions-row">
        {preShooting && (
          <button type="button" className="btn btn-ghost btn-block" onClick={openThemePicker}>
            {t("Change Theme")}
          </button>
        )}
        <button
          type="button"
          className="btn btn-accent btn-block"
          disabled={busy}
          onClick={() => void start()}
        >
          {group && preShooting ? t("Start group walk") : t("Start shooting")}
        </button>
      </div>
    </>
  );
}
