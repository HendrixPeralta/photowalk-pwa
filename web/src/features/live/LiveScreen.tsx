"use client";

import { useEffect, useRef } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import { useThumbUrl } from "@/components/useImageUrl";
import { openGroupRoom } from "@/features/partners/groupWalk";
import { NoRoomSection, RoomBlock, useRoomList } from "@/features/partners/WalkPartnersCard";
import { ChallengeList } from "@/features/walks/ChallengeList";
import { launchIfRequested, launchWalk, openWalkThemePicker, setMode } from "@/features/walks/actions";
import { WALK_MODES } from "@/features/walks/QuickStart";
import { challengesFor, useWalkTheme } from "@/features/walks/walkUi";
import { t } from "@/lib/i18n/core";
import { useNow } from "@/lib/useNow";
import { clockText, modeTitle } from "@/lib/walk";
import { useAppStore } from "@/state/appStore";
import type { ActiveWalk, Frame } from "@/state/types";
import { openModal } from "@/state/ui";
import { logFrames } from "./actions";
import { FrameSheetModal, WalkPhotosModal } from "./FrameSheet";
import { ShareFramesModal } from "./ShareFrames";

/**
 * The screen you look at while you're out walking: the room, the walk clock
 * with Log Shot, the prompt, then the walk's checklist and photos. Everything
 * on it is measured, not simulated: the clock comes from the walk, the photos
 * are the ones you logged, with whatever camera data the files carried.
 */
export function LiveScreen() {
  const walk = useAppStore((s) => s.activeWalk);

  // The Live tab asked for a walk: start it now that this screen is showing.
  useEffect(() => {
    launchIfRequested();
  }, []);

  // A walk still on its brief hasn't begun: nothing of it shows until Start shooting.
  if (!walk?.startedAt) {
    return (
      <section className="view" data-view="hud">
        <StartWalk />
      </section>
    );
  }

  const frames = walk.frames ?? [];
  return (
    <section className="view ds-main" data-view="hud">
      <LiveRoom walk={walk} />
      <Telemetry walk={walk} />
      <Prompt walk={walk} />
      <Challenges walk={walk} />
      {frames.length > 0 && <Shots frames={frames} />}
    </section>
  );
}

/**
 * With no walk under way: the two walk modes, as rows like the + menu's.
 * Picking one opens that walk's brief.
 */
function StartWalk() {
  return (
    <div className="live-modes" role="group" aria-labelledby="live-modes-title">
      <h2 id="live-modes-title" className="live-modes-title t-title-md c-on-surface">{t("Start Photo Walk")}</h2>
      {WALK_MODES.map(({ mode, icon, hint }) => (
        <button
          key={mode}
          type="button"
          className="walk-fab-option"
          aria-labelledby={`live-mode-${mode}`}
          aria-describedby={`live-mode-${mode}-hint`}
          data-track={`live.start-mode:${mode}`}
          onClick={() => {
            setMode(mode);
            launchWalk();
          }}
        >
          <MsIcon name={icon} className="walk-fab-option-icon" />
          <span className="walk-fab-option-text">
            <strong id={`live-mode-${mode}`}>{modeTitle(mode)}</strong>
            <span id={`live-mode-${mode}-hint`}>{t(hint)}</span>
          </span>
          <MsIcon name="chevron-right" className="walk-fab-option-chevron" />
        </button>
      ))}
    </div>
  );
}

/**
 * The walk's room: a group walk's, else this device's room, else the first
 * room the account is in (a new device has no room of its own yet), else the
 * way to make or join one.
 */
function LiveRoom({ walk }: { walk: ActiveWalk }) {
  const current = useAppStore((s) => s.currentRoom);
  const rooms = useRoomList();
  const group = walk.group?.walkId ? walk.group.code : null;
  const code = group ?? current ?? rooms[0]?.code ?? null;
  if (!code) return <NoRoomSection />;
  return (
    <RoomBlock
      code={code}
      summary={rooms.find((r) => r.code === code)}
      onEnter={group ? () => void openGroupRoom(group) : undefined}
      track="live.enter-room"
    />
  );
}

/**
 * The walk clock: the mode over the time out (with time left under it on a
 * guided walk) and, on the right, Log Shot with your count so far.
 */
function Telemetry({ walk }: { walk: ActiveWalk }) {
  const running = Boolean(walk.startedAt && !walk.pausedAt);
  const now = useNow(1000, running);
  // While paused the clock stays at the moment the pause began.
  const elapsed = walk.startedAt ? (walk.pausedAt || now) - walk.startedAt : 0;
  const guided = walk.mode === "guided" && Boolean(walk.durationMin);
  const left = guided ? clockText(Math.max(0, (walk.durationMin ?? 0) * 60000 - elapsed)) : null;

  return (
    <section className="ds-section ds-split walk-clock">
      <div className="ds-col">
        <span className="walk-clock-mode ds-inline">
          <MsIcon name={guided ? "hourglass-top" : "directions-walk"} className="c-primary" />
          <span className="t-label-lg c-on-surface">
            {guided ? t("Challenge · {n} min", { n: walk.durationMin ?? 0 }) : t("Casual Walk")}
          </span>
        </span>
        <span className="walk-clock-time t-display c-secondary t-num" role="timer">
          {walk.startedAt ? clockText(elapsed) : "--:--"}
        </span>
        {left && <span className="walk-clock-left t-body-sm c-variant t-num">{t("{time} left", { time: left })}</span>}
      </div>
      <div className="ds-col ds-col-end">
        <LogShotButton />
        <span className="t-body-sm c-variant t-num">
          {t("Your shots:")} <strong className="walk-clock-count t-mono c-on-surface">{(walk.frames ?? []).length}</strong>
        </span>
      </div>
    </section>
  );
}

/** The theme and its brief: the room's prompt on a group walk, which nobody swaps alone. */
function Prompt({ walk }: { walk: ActiveWalk }) {
  const theme = useWalkTheme();
  const group = Boolean(walk.group?.walkId);
  return (
    <section className="ds-section ds-gap-sm">
      <header className="ds-row ds-row-sm">
        <div className="ds-inline-sm">
          <MsIcon name="lightbulb" className="c-secondary" />
          <h2 className="mission-title ds-heading t-title-md c-on-surface">{theme ? theme.title : t("Walk in progress")}</h2>
        </div>
        <div className="ds-inline-sm">
          <span className="t-label-sm c-variant">{group ? t("Room prompt") : t("Theme")}</span>
          {!group && (
            <button
              type="button"
              className="ds-btn ds-btn-secondary ds-btn-icon"
              aria-label={t("Change Theme")}
              title={t("Change Theme")}
              data-track="live.change-theme"
              onClick={openWalkThemePicker}
            >
              <MsIcon name="shuffle" />
            </button>
          )}
        </div>
      </header>
      <p className="mission-hint ds-text t-body-md c-variant">
        {theme ? theme.brief : t("Pick a subject and keep shooting it from new angles.")}
      </p>
    </section>
  );
}

/** A guided or group walk's mini-challenges, with how far along they are. A casual walk has none. */
function Challenges({ walk }: { walk: ActiveWalk }) {
  const theme = useWalkTheme();
  const challenges = challengesFor(theme, walk);
  const done = walk.challengesChecked.filter(Boolean).length;
  const total = walk.challengesChecked.length;
  if (!challenges.length) return null;
  return (
    <section className="ds-section mission-card">
      <header className="ds-row ds-row-sm">
        <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Mini-challenges")}</h2>
        {total > 0 && (
          <span className="ds-inline-sm">
            <span className="ds-pips" aria-hidden="true">
              {walk.challengesChecked.map((_, i) => <span key={i} className={`ds-pip mission-pip${i < done ? " done" : ""}`} />)}
            </span>
            <span className="mission-progress-text t-label-sm t-mono c-variant t-num">
              {t("Progress: {pct}%", { pct: Math.round((done / total) * 100) })}
            </span>
          </span>
        )}
      </header>
      <ChallengeList challenges={challenges} />
    </section>
  );
}

/** The newest three photos, and the ways to the rest and to share them. */
function Shots({ frames }: { frames: Frame[] }) {
  return (
    <section className="ds-section">
      <header className="ds-row ds-row-sm">
        <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Photos")}</h2>
      </header>
      <div className="ds-shots capture-strip">
        {frames.slice(-3).map((frame) => <CaptureChip key={frame.id} frame={frame} />)}
      </div>
      <div className="ds-actions capture-actions-row">
        {/* Older photos are off the strip, so they need their own way in to be labelled or removed. */}
        {frames.length > 3 && (
          <button type="button" className="ds-btn ds-btn-secondary" data-track="live.all-photos" onClick={() => openModal(<WalkPhotosModal />)}>
            {t("See all {n} photos", { n: frames.length })}
          </button>
        )}
        <button type="button" className="ds-btn ds-btn-secondary" data-track="live.share-photos" onClick={() => openModal(<ShareFramesModal frames={frames} />)}>
          <MsIcon name="share" />
          <span>{t("Share or save")}</span>
        </button>
      </div>
    </section>
  );
}

function CaptureChip({ frame }: { frame: Frame }) {
  const url = useThumbUrl(frame.imageId);
  return (
    <button type="button" className="capture-chip" data-track="live.photo-sheet" onClick={() => openModal(<FrameSheetModal frameId={frame.id} />)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
      <img src={url ?? undefined} alt="" />
      <span className="capture-chip-meta">
        <strong>#{frame.index} {frame.label}</strong>
        <span>{frame.exposure || t("no camera data")}</span>
      </span>
    </button>
  );
}

/** Log Shot: picks one or more photos from the camera roll and logs them to the walk. */
function LogShotButton() {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="ds-btn ds-btn-primary" data-track="live.log-photo-tap" onClick={() => inputRef.current?.click()}>
        <MsIcon name="add-a-photo" />
        <span>{t("Log Shot")}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="visually-hidden"
        // Opened by the button above, which is what assistive tech should see.
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          void logFrames(files);
        }}
      />
    </>
  );
}
