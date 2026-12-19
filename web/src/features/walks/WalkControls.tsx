"use client";

import { usePathname } from "next/navigation";
import { MsIcon } from "@/components/icons/MsIcon";
import { t } from "@/lib/i18n/core";
import { viewForPath } from "@/routes";
import { useAppStore } from "@/state/appStore";
import { finishWalk, pauseWalk, requestDiscardWalk, resumeWalk } from "./actions";

/**
 * The open walk's action dock, above the tabs on Walks and Live Walk: pause
 * or resume, Finish Walk, and discard. Only once Start shooting is tapped; a
 * walk still on its brief isn't under way.
 */
export function WalkDock() {
  const view = viewForPath(usePathname());
  const walk = useAppStore((s) => (s.activeWalk?.startedAt ? s.activeWalk : null));
  if (!walk || (view !== "walks" && view !== "hud")) return null;
  const paused = Boolean(walk.pausedAt);

  return (
    <div className="walk-dock">
      <button
        type="button"
        className="ds-btn ds-btn-secondary ds-btn-icon"
        // A group walk keeps one clock for everyone.
        disabled={Boolean(walk.group?.walkId)}
        aria-label={paused ? t("Resume Walk") : t("Pause Walk")}
        title={paused ? t("Resume Walk") : t("Pause Walk")}
        onClick={paused ? resumeWalk : pauseWalk}
      >
        <MsIcon name={paused ? "play-arrow" : "pause"} />
      </button>
      <button type="button" className="ds-btn ds-btn-primary" onClick={() => finishWalk(false)}>
        {t("Finish Walk")}
      </button>
      <button
        type="button"
        className="ds-btn ds-btn-danger ds-btn-icon"
        aria-label={t("Discard Walk")}
        title={t("Discard Walk")}
        onClick={requestDiscardWalk}
      >
        <MsIcon name="delete" />
      </button>
    </div>
  );
}
