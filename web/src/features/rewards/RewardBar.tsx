"use client";

import { MsIcon } from "@/components/icons/MsIcon";
import { t } from "@/lib/i18n/core";
import { rewardTimeline } from "@/lib/rewards";
import { totalActivityHours } from "@/lib/stats";
import { useAppStore } from "@/state/appStore";
import { openModal } from "@/state/ui";
import { claimReward } from "./actions";
import { ManageRewardsModal } from "./ManageRewards";

const openManage = () => openModal(<ManageRewardsModal />, { bare: true });

/** Reward progress: rewards ready to claim and the next ones due, each with its own bar. */
export function RewardBar() {
  const rewards = useAppStore((s) => s.rewards);
  const total = useAppStore((s) => totalActivityHours(s.activityLog));
  const { stops } = rewardTimeline(rewards, total);

  return (
    <section className="ds-section reward-bar">
      <header className="ds-row ds-row-sm">
        <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Reward progress")}</h2>
      </header>

      {stops.length ? (
        <ul className="ds-list">
          {stops.map((s, i) => (
            <li key={s.id ?? `next-${i}`} className="reward-leg ds-col ds-gap-sm">
              <div className="ds-row ds-row-sm">
                <span className="t-label-lg c-on-surface">{s.title}</span>
                <span className="ds-inline-sm">
                  <span className="t-body-sm c-variant t-num">{s.note}</span>
                  {s.ready && s.id && (
                    <button type="button" className="ds-btn ds-btn-primary" onClick={() => claimReward(s.id!)}>{t("Claim")}</button>
                  )}
                </span>
              </div>
              <div
                className="ds-track"
                role="progressbar"
                aria-label={s.title}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(s.progress)}
              >
                {/* A 2% floor, so any progress at all reads as a nub rather than a hairline. */}
                <div className="ds-track-fill" style={{ width: `${s.progress > 0 ? Math.max(s.progress, 2) : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ds-text t-body-md c-variant">
          {/* Every reward claimed is a different place from never having set one. */}
          {rewards.length > 0
            ? t("Every reward is claimed. Set a new one to give your next walks a target.")
            : t("No rewards yet. Pick a treat and set how many hours of shooting it costs, to give your next walks a target.")}
        </p>
      )}

      <div>
        <button type="button" className="ds-btn ds-btn-secondary" data-track="reward.manage" onClick={openManage}>
          <MsIcon name="emoji-events" className="c-secondary" />
          <span>{stops.length ? t("Manage rewards") : t("Set a reward")}</span>
        </button>
      </div>
    </section>
  );
}
