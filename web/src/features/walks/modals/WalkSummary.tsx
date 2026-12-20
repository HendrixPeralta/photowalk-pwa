"use client";

import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { useThumbUrl } from "@/components/useImageUrl";
import { t } from "@/lib/i18n/core";
import type { Milestone } from "@/lib/milestones";
import { navigate } from "@/lib/nav";
import { activeRewardProgress } from "@/lib/rewards";
import { totalActivityHours, totalFramesLogged } from "@/lib/stats";
import { formatHours } from "@/lib/util";
import { useAppStore } from "@/state/appStore";
import type { Frame, Reward, WalkRecord } from "@/state/types";
import { closeModal, openModal } from "@/state/ui";
import { openAnalysis } from "@/features/analysis/request";
import { ShareFramesModal } from "@/features/live/ShareFrames";

interface SummaryProps {
  record: WalkRecord;
  frames: readonly Frame[];
  auto: boolean;
  unlocked: readonly Reward[];
  milestones: readonly Milestone[];
}

/** The icon each kind of milestone wears in the summary's list. */
function milestoneIcon(id: string): SymbolName {
  if (id.startsWith("hours-")) return "schedule";
  if (id.startsWith("walks-")) return "directions-walk";
  if (id.startsWith("streak-")) return "local-fire-department";
  return "check-circle";
}

/** One line of the summary's list: an amber icon, a title and a line under it. */
function Feat({ icon, title, detail }: { icon: SymbolName; title: string; detail?: string }) {
  return (
    <li className="ds-feat">
      <MsIcon name={icon} className="c-secondary" />
      <div className="ds-col">
        <span className="t-title-md c-on-surface">{title}</span>
        {detail && <p className="ds-text t-body-sm c-variant">{detail}</p>}
      </div>
    </li>
  );
}

/** What the walk added up to, anything it unlocked, and where to go next. */
export function WalkSummaryModal({ record, frames, auto, unlocked, milestones }: SummaryProps) {
  const totalHours = useAppStore((s) => totalActivityHours(s.activityLog));
  const totalFrames = useAppStore((s) => totalFramesLogged(s.frameLog));
  const rewards = useAppStore((s) => s.rewards);

  // Only rewards still in progress: the ones just unlocked are listed on their own.
  const toward = activeRewardProgress(rewards, totalHours).filter((r) => !r.done).slice(0, 3);
  const hasRows = record.challengeCount > 0 || unlocked.length > 0 || milestones.length > 0 || toward.length > 0;

  const share = () => {
    // Pick which of this walk's photos go to a room or the album. With none, the Share tab.
    if (frames.length) {
      const summary = { record, frames, auto, unlocked, milestones };
      openModal(<ShareFramesModal frames={frames} back={() => openModal(<WalkSummaryModal {...summary} />, { bare: true })} />);
      return;
    }
    closeModal();
    navigate("share");
  };

  return (
    <div className="ds-dialog-body">
      <header className="ds-dialog-head">
        <div className="ds-inline-sm">
          <MsIcon name="check-circle" className="c-secondary" />
          <h2 className="ds-heading t-headline-md c-on-surface">{auto ? t("Time's up, nice work!") : t("Walk complete!")}</h2>
        </div>
        <button type="button" className="ds-btn ds-btn-secondary ds-btn-icon ds-dialog-close" aria-label={t("Close")} onClick={closeModal}>
          <MsIcon name="close" />
        </button>
      </header>

      <div className="ds-metrics">
        <div className="ds-metric">
          <span className="summary-stat-value t-display c-secondary t-num">{formatHours(totalHours)}</span>
          <span className="summary-stat-delta t-body-sm c-variant t-num">{t("+{n} this walk", { n: formatHours(record.hours) })}</span>
        </div>
        <div className="ds-metric">
          <span className="summary-stat-value t-display c-secondary t-num">{totalFrames}</span>
          <span className="summary-stat-delta t-body-sm c-variant t-num">
            {totalFrames === 1 ? t("photo · +{n} this walk", { n: frames.length }) : t("photos · +{n} this walk", { n: frames.length })}
          </span>
        </div>
      </div>

      {hasRows && (
        <ul className="ds-rows ds-list-flat">
          {record.challengeCount > 0 && (
            <Feat icon="lightbulb" title={t("{done} of {total} mini-challenges done", { done: record.challengesDone, total: record.challengeCount })} />
          )}
          {unlocked.map((r) => (
            <Feat
              key={r.id}
              icon="emoji-events"
              title={t("Reward earned: {title}", { title: r.title })}
              detail={t("You put in the {hours}. Claim it on the Walks tab.", { hours: formatHours(r.targetHours) })}
            />
          ))}
          {milestones.map((m) => <Feat key={m.id} icon={milestoneIcon(m.id)} title={m.title} detail={m.detail} />)}
          {toward.map((r) => (
            <Feat key={r.id} icon="emoji-events" title={r.title} detail={t("{hours} to go", { hours: formatHours(r.remaining) })} />
          ))}
        </ul>
      )}

      <footer className="ds-dialog-foot">
        <div className="ds-row ds-row-sm">
          <button type="button" className="ds-btn ds-btn-primary ds-grow" data-track="walk-summary.analyze-photo" onClick={() => openModal(<FramePickerModal frames={frames} />)}>
            <MsIcon name="auto-awesome" />
            <span>{t("Analyze your best shots")}</span>
          </button>
          <button type="button" className="ds-btn ds-btn-secondary ds-btn-icon" aria-label={t("Share your shots")} data-track="walk-summary.share" onClick={share}>
            <MsIcon name="share" />
          </button>
        </div>
        <button type="button" className="ds-btn ds-btn-secondary" onClick={closeModal}>{t("Done")}</button>
      </footer>
    </div>
  );
}

/** Hands one of the walk's frames to Analysis. Always asked, so the choice is the user's. */
export function FramePickerModal({ frames }: { frames: readonly Frame[] }) {
  if (!frames.length) {
    return (
      <>
        <h3>{t("Pick a photo to analyze")}</h3>
        <p className="empty-state-sm">{t("No frames logged on this walk.")}</p>
        <button
          type="button"
          className="btn btn-accent btn-block"
          onClick={() => {
            closeModal();
            navigate("analyze");
          }}
        >
          {t("Analyze a sample photo instead")}
        </button>
      </>
    );
  }

  return (
    <>
      <h3>{t("Pick a photo to analyze")}</h3>
      <div className="album-grid">
        {frames.map((frame) => <FrameThumb key={frame.id} frame={frame} />)}
      </div>
    </>
  );
}

function FrameThumb({ frame }: { frame: Frame }) {
  const url = useThumbUrl(frame.imageId);
  return (
    <button
      type="button"
      className="album-thumb"
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
      onClick={() => {
        closeModal();
        openAnalysis({ imageId: frame.imageId, exif: frame.exif }, "walk");
      }}
    >
      <span className="album-thumb-tag">#{frame.index}</span>
    </button>
  );
}
