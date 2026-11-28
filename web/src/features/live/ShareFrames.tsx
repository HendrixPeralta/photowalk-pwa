"use client";

import { useEffect, useState } from "react";
import { create } from "zustand";
import { useImageUrl } from "@/components/useImageUrl";
import { t } from "@/lib/i18n/core";
import { LIMITS, type PhotoQuota } from "@/lib/rooms/protocol";
import { roomsApi } from "@/lib/roomsApi";
import { useAppStore } from "@/state/appStore";
import type { Frame } from "@/state/types";
import { closeModal } from "@/state/ui";
import { shareFramesToRoom } from "@/features/partners/rooms";
import { handleRoomFailure } from "@/features/partners/roomStore";
import { markFramesShared } from "./actions";

// Once a walk ends its photos live only in the summary, so shares made from
// there are remembered here for the rest of the session. During a walk they
// are also written onto the walk's frames (markFramesShared), which survives
// a reload.
const useSharedAfterWalk = create<Record<string, string[]>>(() => ({}));

function recordShared(frameIds: readonly string[], code: string): void {
  markFramesShared(frameIds, code);
  useSharedAfterWalk.setState((s) => {
    const next = { ...s };
    for (const id of frameIds) next[id] = [...(next[id] ?? []), code];
    return next;
  });
}

/** Why no more photos can be picked: whichever limit is the tighter one. */
function limitLine(quota: PhotoQuota): string {
  const daily = quota.todayLeft <= quota.roomLeft;
  if (daily) {
    return quota.todayLeft === 0
      ? t("You've posted {max} photos today, the daily limit. Try again tomorrow.", { max: LIMITS.photosPerUserPerDay })
      : t("You can post {n} more today ({max} a day).", { n: quota.todayLeft, max: LIMITS.photosPerUserPerDay });
  }
  return quota.roomLeft === 0
    ? t("The room is full ({max} photos).", { max: LIMITS.photosPerRoom })
    : t("The room has space for {n} more photos ({max} max).", { n: quota.roomLeft, max: LIMITS.photosPerRoom });
}

/**
 * Posts a walk's photos to the room you're in: all of them, or the ones you
 * pick. Shows how much room is left and how many posts you have today, and
 * won't let you pick more than fits. `back` reopens whatever sheet this was
 * opened from.
 */
export function ShareFramesModal({ frames, back }: { frames: readonly Frame[]; back?: () => void }) {
  const code = useAppStore((s) => s.currentRoom);
  const afterWalk = useSharedAfterWalk();
  const [quota, setQuota] = useState<PhotoQuota | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [atLimit, setAtLimit] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const isShared = (f: Frame) => Boolean(code && (f.sharedTo?.includes(code) || afterWalk[f.id]?.includes(code)));
  const cap = quota ? Math.min(quota.roomLeft, quota.todayLeft) : 0;

  useEffect(() => {
    if (!code) return;
    let live = true;
    void roomsApi.quota(code).then((res) => {
      if (!live) return;
      if (!res.ok) {
        handleRoomFailure(res.error);
        setFailed(true);
        return;
      }
      setQuota(res.data);
      // Start with every photo not yet in this room, as many as fit.
      const fits = Math.min(res.data.roomLeft, res.data.todayLeft);
      setSelected(new Set(frames.filter((f) => !isShared(f)).slice(0, fits).map((f) => f.id)));
    });
    return () => { live = false; };
    // Asked once per opening: the selection shouldn't reset under the person's thumb.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const done = () => (back ? back() : closeModal());

  if (!code) {
    return (
      <>
        <h3>{t("Share to Room")}</h3>
        <p className="empty-state-sm">{t("Create or join a room in the Walk Partners card on this screen, then share your walk's photos with it.")}</p>
        <button type="button" className="btn btn-accent btn-block" onClick={done}>{t("Close")}</button>
      </>
    );
  }

  const toggle = (id: string) => {
    if (progress) return;
    const next = new Set(selected);
    if (next.has(id)) {
      next.delete(id);
      setAtLimit(false);
    } else if (next.size >= cap) {
      setAtLimit(true);
      return;
    } else {
      next.add(id);
    }
    setSelected(next);
  };

  const allPicked = selected.size > 0 && selected.size >= Math.min(frames.length, cap);
  const toggleAll = () => {
    setAtLimit(false);
    setSelected(allPicked ? new Set() : new Set(frames.slice(0, cap).map((f) => f.id)));
  };

  const share = async () => {
    const picked = frames.filter((f) => selected.has(f.id));
    if (!picked.length) return;
    setProgress({ done: 0, total: picked.length });
    const posted = await shareFramesToRoom(picked, (d, n) => setProgress({ done: d, total: n }));
    setProgress(null);
    if (posted.length) recordShared(posted, code);
    if (posted.length === picked.length) {
      done();
      return;
    }
    // Something didn't go (the reason was already shown): keep what's left picked and recount.
    setSelected(new Set(picked.filter((f) => !posted.includes(f.id)).map((f) => f.id)));
    const res = await roomsApi.quota(code);
    if (res.ok) setQuota(res.data);
  };

  const n = selected.size;
  return (
    <>
      <h3>{t("Share to Room")}</h3>
      {quota ? (
        <div className="share-quota">
          <span>{t("Room {code}: {used} of {max} photos", { code, used: LIMITS.photosPerRoom - quota.roomLeft, max: LIMITS.photosPerRoom })}</span>
          <span>{t("{n} of {max} posts left today", { n: quota.todayLeft, max: LIMITS.photosPerUserPerDay })}</span>
        </div>
      ) : (
        <p className="muted">{failed ? t("Couldn't check the room. Try again in a moment.") : t("Checking the room…")}</p>
      )}
      {quota && (atLimit || cap === 0) && <p className="error-text share-limit" role="status">{limitLine(quota)}</p>}

      {quota && cap > 0 && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll} disabled={Boolean(progress)}>
          {allPicked ? t("Select none") : t("Select all")}
        </button>
      )}
      <div className="album-grid">
        {frames.map((frame) => (
          <ShareThumb
            key={frame.id}
            frame={frame}
            picked={selected.has(frame.id)}
            shared={isShared(frame)}
            disabled={!quota || Boolean(progress)}
            onToggle={() => toggle(frame.id)}
          />
        ))}
      </div>

      <div className="theme-actions">
        <button type="button" className="btn btn-accent btn-block" disabled={!quota || n === 0 || Boolean(progress)} onClick={share}>
          {progress
            ? t("Sharing {done} of {total}…", { done: Math.min(progress.done + 1, progress.total), total: progress.total })
            : n === 1 ? t("Share 1 photo") : t("Share {n} photos", { n })}
        </button>
        <button type="button" className="btn btn-ghost btn-block" disabled={Boolean(progress)} onClick={done}>
          {back ? t("Back") : t("Cancel")}
        </button>
      </div>
    </>
  );
}

function ShareThumb({ frame, picked, shared, disabled, onToggle }: {
  frame: Frame; picked: boolean; shared: boolean; disabled: boolean; onToggle: () => void;
}) {
  const url = useImageUrl(frame.imageId);
  return (
    <button
      type="button"
      className={`album-thumb share-thumb${picked ? " share-thumb-picked" : ""}`}
      aria-label={t("Frame #{n}", { n: frame.index })}
      aria-pressed={picked}
      disabled={disabled}
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
      onClick={onToggle}
    >
      <span className="share-thumb-check" aria-hidden="true">{picked ? "✓" : ""}</span>
      <span className="album-thumb-tag">#{frame.index}{shared ? ` · ${t("Posted")}` : ""}</span>
    </button>
  );
}
