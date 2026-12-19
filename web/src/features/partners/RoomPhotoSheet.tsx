"use client";

// One shared shot, opened from the room's grid. Laid out like a photo app's
// post: the picture, who shared it, a row of Like, Comments and Analyze, the
// stars, and a comment box along the bottom with the trash beside it. The
// comments slide up over the photo as a sheet, half way or (dragged up) all
// the way, and back down. A comment can carry a marked-up copy of the photo
// (MarkupEditor), shown in the thread and full size on tap.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/icons/Icon";
import { openAnalysis } from "@/features/analysis/request";
import { t } from "@/lib/i18n/core";
import { LIMITS, MAX_STARS, type RoomComment, type RoomPhoto, type RoomRating, type RoomSnapshot } from "@/lib/rooms/protocol";
import { formatTime } from "@/lib/util";
import { useAccount } from "@/state/account";
import { closeModal } from "@/state/ui";
import { likesOf, personName, ratingOf } from "./debrief";
import { openMarkupEditor } from "./MarkupEditor";
import { ensureRoomImage, roomImageId, useMarkupUrl, useRoomPhotoUrl } from "./roomImages";
import { addComment, deletePhoto, likePhoto, ratePhoto } from "./rooms";
import { useCurrentRoom } from "./roomStore";

/** Quick reactions above the comment box: tapping one adds it to the comment. */
const QUICK_EMOJI = ["❤️", "🙌", "🔥", "👏", "😢", "😍", "😮", "😂"];

type SheetState = "closed" | "half" | "full";
/** How far a drag has to go to count as one. */
const DRAG_PX = 40;

export const ratingLabel = ({ average, count }: RoomRating) =>
  count === 1
    ? t("Average {avg} stars from 1 rating", { avg: average.toFixed(1) })
    : t("Average {avg} stars from {n} ratings", { avg: average.toFixed(1), n: count });

export function RoomPhotoSheet({ photoId, initialSheet = "closed" }: { photoId: string; initialSheet?: SheetState }) {
  const room = useCurrentRoom();
  const me = useAccount((s) => s.user?.id);
  const photo = room?.photos.find((p) => p.id === photoId);
  const url = useRoomPhotoUrl(photo?.id);
  const [sheet, setSheet] = useState<SheetState>(initialSheet);
  const [viewing, setViewing] = useState<RoomComment | null>(null);
  if (!room || !photo) return <p className="muted">{t("This photo was taken down.")}</p>;
  const name = personName(room, photo.userId);
  const isMine = photo.userId === me;
  const mayDelete = isMine || room.hostId === me;
  const comments = photo.comments;

  return (
    <div className="room-photo">
      <div className="room-photo-stage">
        <div className="room-photo-body">
          <PhotoFrame photo={photo} url={url} name={name} canLike={!isMine} />
          <div className="room-photo-head">
            <Avatar user={room.people[photo.userId]} />
            <strong>{name}</strong>
            <span className="muted">{formatTime(photo.ts)}</span>
          </div>
          <div className="room-photo-actions">
            <LikeButton photo={photo} canLike={!isMine} />
            <button
              type="button"
              className="room-action-btn"
              aria-label={t("Show comments")}
              onClick={() => setSheet("half")}
            >
              <Icon name="chat" />
              {comments.length > 0 && <span>{comments.length}</span>}
            </button>
            {url && (
              <button
                type="button"
                className="room-action-btn"
                aria-label={t("Analyze this shot")}
                onClick={async () => {
                  await ensureRoomImage(photo.id);
                  closeModal();
                  openAnalysis({ imageId: roomImageId(photo.id), exif: photo.exif }, "room");
                }}
              >
                <Icon name="contrast" />
                <span>{t("Analyze")}</span>
              </button>
            )}
            {url && (
              <button
                type="button"
                className="room-action-btn"
                aria-label={t("Mark up this shot")}
                onClick={() => openMarkupEditor(photo.id)}
              >
                <Icon name="pencil" />
                <span>{t("Mark up")}</span>
              </button>
            )}
          </div>
          <LikeCount photo={photo} />
          {photo.note && <p className="room-photo-note"><strong>{name}</strong> {photo.note}</p>}
          <PhotoRating photo={photo} isMine={isMine} />
          <CommentPreview room={room} photo={photo} onOpen={() => setSheet("half")} />
        </div>
        <CommentSheet room={room} photo={photo} state={sheet} onState={setSheet} onView={setViewing} />
      </div>
      {viewing && <MarkupView room={room} comment={viewing} onClose={() => setViewing(null)} />}
      <Composer photo={photo} mayDelete={mayDelete} onPosted={() => setSheet((s) => (s === "closed" ? "half" : s))} />
    </div>
  );
}

/* ---------- The picture ---------- */

/** The photo. A double tap likes it (never unlikes), with a heart that pops up. */
function PhotoFrame({ photo, url, name, canLike }: { photo: RoomPhoto; url: string | null | undefined; name: string; canLike: boolean }) {
  const [burst, setBurst] = useState(0);
  return (
    <div
      className="room-photo-frame"
      onDoubleClick={() => {
        if (!canLike) return;
        setBurst((n) => n + 1);
        if (!likesOf(photo).mine) void likePhoto(photo.id, true);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
      {url && <img className="detail-image" src={url} alt={t("Shared by {name}", { name })} />}
      {burst > 0 && <span key={burst} className="room-like-burst" aria-hidden="true"><Icon name="heart" /></span>}
    </div>
  );
}

/* ---------- Likes ---------- */

function LikeButton({ photo, canLike }: { photo: RoomPhoto; canLike: boolean }) {
  const likes = likesOf(photo);
  // Shown straight away, while the server catches up.
  const [pending, setPending] = useState<boolean | null>(null);
  const liked = pending ?? likes.mine;
  if (!canLike) {
    return <span className="room-action-btn room-like-btn is-static" aria-hidden="true"><Icon name="heart" /></span>;
  }
  return (
    <button
      type="button"
      className={`room-action-btn room-like-btn${liked ? " on" : ""}`}
      aria-label={t("Like this photo")}
      aria-pressed={liked}
      disabled={pending !== null}
      onClick={async () => {
        setPending(!liked);
        await likePhoto(photo.id, !liked);
        setPending(null);
      }}
    >
      <Icon name="heart" />
    </button>
  );
}

function LikeCount({ photo }: { photo: RoomPhoto }) {
  const { count } = likesOf(photo);
  if (!count) return null;
  return <p className="room-like-count">{count === 1 ? t("1 like") : t("{n} likes", { n: count })}</p>;
}

/* ---------- Stars ---------- */

/**
 * The photo's stars. Someone else's photo: tap a star to rate it, the same
 * star again to take the rating back. Your own: only the totals.
 */
function PhotoRating({ photo, isMine }: { photo: RoomPhoto; isMine: boolean }) {
  const rating = ratingOf(photo);
  const [pending, setPending] = useState<number | null | undefined>(undefined);
  const mine = pending === undefined ? rating.mine : pending;
  const totals = rating.count ? ratingLabel(rating) : t("No ratings yet.");

  const rate = async (n: number) => {
    const next = mine === n ? null : n;
    setPending(next);
    await ratePhoto(photo.id, next);
    setPending(undefined);
  };

  return (
    <div className="room-rating">
      {!isMine && (
        <div className="review-stars room-rating-stars" role="radiogroup" aria-label={t("Rate this photo")}>
          {Array.from({ length: MAX_STARS }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              className={`review-star${mine !== null && n <= mine ? " on" : ""}`}
              role="radio"
              aria-checked={n === mine}
              aria-label={n === 1 ? t("1 star") : t("{n} stars", { n })}
              disabled={pending !== undefined}
              onClick={() => void rate(n)}
            >
              ★
            </button>
          ))}
        </div>
      )}
      <p className="hint room-rating-totals">{totals}</p>
    </div>
  );
}

/* ---------- Comments ---------- */

/** Under the photo: the latest two comments and a way into all of them. */
function CommentPreview({ room, photo, onOpen }: { room: RoomSnapshot; photo: RoomPhoto; onOpen: () => void }) {
  const n = photo.comments.length;
  if (!n) return <p className="muted room-comment-empty">{t("No comments yet. Be the first!")}</p>;
  return (
    <div className="room-comment-preview">
      {n > 2 && (
        <button type="button" className="room-comment-more" onClick={onOpen}>{t("View all {n} comments", { n })}</button>
      )}
      {photo.comments.slice(-2).map((c) => (
        <p key={c.id} className="comment">
          <strong>{personName(room, c.userId)}</strong> {c.text}
          {c.image && (
            <button type="button" className="room-comment-markup-tag" onClick={onOpen}>
              <Icon name="pencil" /> {t("Marked-up copy")}
            </button>
          )}
        </p>
      ))}
    </div>
  );
}

/**
 * Every comment, in a sheet over the photo. Drag the handle up to cover the
 * whole photo, down to shrink it or put it away; tapping the handle switches
 * between half and full.
 */
function CommentSheet({ room, photo, state, onState, onView }: {
  room: RoomSnapshot; photo: RoomPhoto; state: SheetState; onState: (s: SheetState) => void; onView: (c: RoomComment) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; moved: boolean } | null>(null);
  const [dy, setDy] = useState(0);
  const n = photo.comments.length;

  // Newest at the bottom, in view, as a comment arrives or the sheet opens.
  // One taller than the sheet (a marked-up copy) shows from its top, name first.
  useEffect(() => {
    const list = listRef.current;
    if (state === "closed" || !list) return;
    list.scrollTop = list.scrollHeight;
    const last = list.lastElementChild;
    const hidden = last ? list.getBoundingClientRect().top - last.getBoundingClientRect().top : 0;
    if (hidden > 0) list.scrollTop -= hidden;
  }, [n, state]);

  const down = (e: ReactPointerEvent) => {
    drag.current = { y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent) => {
    if (!drag.current) return;
    const d = e.clientY - drag.current.y;
    if (Math.abs(d) > 4) drag.current.moved = true;
    setDy(state === "full" ? Math.max(0, d) : d);
  };
  const up = () => {
    const d = dy;
    const wasDrag = drag.current?.moved;
    drag.current = null;
    setDy(0);
    if (!wasDrag) { onState(state === "full" ? "half" : "full"); return; }
    if (d < -DRAG_PX) onState("full");
    else if (d > DRAG_PX) onState(state === "full" ? "half" : "closed");
  };

  return (
    <section
      className={`room-comment-sheet is-${state}${dy ? " is-dragging" : ""}`}
      style={dy ? { transform: `translateY(${dy}px)` } : undefined}
      aria-label={t("Comments")}
      aria-hidden={state === "closed"}
      inert={state === "closed"}
    >
      <div className="room-comment-sheet-head">
        <button
          type="button"
          className="room-comment-handle"
          aria-label={state === "full" ? t("Shrink comments") : t("Expand comments")}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => { drag.current = null; setDy(0); }}
        >
          <span />
        </button>
        <h3>{t("Comments")}</h3>
        <button type="button" className="room-comment-close" aria-label={t("Close comments")} onClick={() => onState("closed")}>
          <Icon name="chevron-down" />
        </button>
      </div>
      <div ref={listRef} className="room-comment-list">
        {n ? photo.comments.map((c) => (
          <div key={c.id} className="room-comment">
            <Avatar user={room.people[c.userId]} />
            <div>
              <p className="room-comment-meta"><strong>{personName(room, c.userId)}</strong> <span>{formatTime(c.ts)}</span></p>
              {c.text && <p className="room-comment-text">{c.text}</p>}
              {c.image && <CommentImage room={room} comment={c} onOpen={() => onView(c)} />}
            </div>
          </div>
        )) : <p className="muted room-comment-empty">{t("No comments yet. Be the first!")}</p>}
      </div>
    </section>
  );
}

/* ---------- Marked-up copies ---------- */

/** A marked-up copy in the thread, at its own shape; a tap opens it full size. */
function CommentImage({ room, comment, onOpen }: { room: RoomSnapshot; comment: RoomComment; onOpen: () => void }) {
  const url = useMarkupUrl(comment.id);
  const { width, height } = comment.image!;
  const name = personName(room, comment.userId);
  return (
    <button
      type="button"
      className="room-comment-image"
      style={{ aspectRatio: `${width} / ${height}` }}
      aria-label={t("Open {name}'s marked-up copy", { name })}
      onClick={onOpen}
      disabled={!url}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
      {url ? <img src={url} alt="" /> : <span className="muted">{url === null ? t("Not available offline.") : t("Loading…")}</span>}
    </button>
  );
}

/** A marked-up copy over the whole sheet. A tap anywhere, or Close, puts it away. */
function MarkupView({ room, comment, onClose }: { room: RoomSnapshot; comment: RoomComment; onClose: () => void }) {
  const url = useMarkupUrl(comment.id);
  const name = personName(room, comment.userId);
  return (
    <div className="room-markup-view" role="dialog" aria-label={t("{name}'s marked-up copy", { name })} onClick={onClose}>
      <button type="button" className="room-markup-view-close" aria-label={t("Close")} onClick={onClose}>
        <Icon name="close" />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
      {url && <img src={url} alt={t("{name}'s marked-up copy", { name })} />}
      <p className="room-markup-view-caption">
        <strong>{name}</strong> {comment.text}
      </p>
    </div>
  );
}

/* ---------- The comment box ---------- */

/**
 * Quick reactions, then the comment box with Post inside it and, for the
 * poster or the host, the trash beside it. Opening the photo never puts the
 * cursor here, so the keyboard stays down until someone taps the box.
 */
function Composer({ photo, mayDelete, onPosted }: { photo: RoomPhoto; mayDelete: boolean; onPosted: () => void }) {
  const [text, setText] = useState("");
  const [confirming, setConfirming] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  if (confirming) {
    return (
      <div className="room-composer room-composer-confirm">
        <p>{t("Take down this photo?")}</p>
        <div className="theme-actions">
          <button type="button" className="btn btn-danger-solid" onClick={async () => { if (await deletePhoto(photo.id)) closeModal(); }}>
            {t("Delete for everyone")}
          </button>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => setConfirming(false)}>{t("Keep it")}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="room-composer">
      <div className="room-emoji-row">
        {QUICK_EMOJI.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="room-emoji"
            onClick={() => {
              setText((s) => (s + emoji).slice(0, LIMITS.commentText));
              inputRef.current?.focus();
            }}
          >
            {emoji}
          </button>
        ))}
      </div>
      <div className="room-composer-row">
        <form
          className="room-comment-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await addComment(photo.id, text)) { setText(""); onPosted(); }
          }}
        >
          <input
            ref={inputRef}
            type="text"
            data-no-autofocus
            placeholder={t("Add a comment")}
            aria-label={t("Add a comment")}
            maxLength={LIMITS.commentText}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="room-comment-post" disabled={!text.trim()}>{t("Post")}</button>
        </form>
        {mayDelete && (
          <button
            type="button"
            className="room-trash-btn"
            aria-label={t("Take down this photo")}
            title={t("Take down this photo")}
            onClick={() => setConfirming(true)}
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
    </div>
  );
}
