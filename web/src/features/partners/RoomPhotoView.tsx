"use client";

// One shared shot, full screen on the room page, as the design draws it: the
// top bar turns into back, who posted it and (for them or the host) take it
// down; under it the toolbar strip (camera settings, Save, Analyze, Undo,
// Draw), the photo edge to edge with a pen layer, the likes / comments /
// rating row, and the thread. The feedback box docks above the tabs; with a
// drawing on the photo, Post sends a marked-up copy with the text as its note.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { MsIcon } from "@/components/icons/MsIcon";
import { addRoomPhotoToAlbum } from "@/features/album/addPhotos";
import { openAnalysis } from "@/features/analysis/request";
import { t } from "@/lib/i18n/core";
import { canvasToBlob, loadImage } from "@/lib/image";
import { LIMITS, MAX_STARS, ROOM_MAX_DIM, type RoomComment, type RoomPhoto, type RoomRating, type RoomSnapshot } from "@/lib/rooms/protocol";
import { formatTime } from "@/lib/util";
import { useAccount } from "@/state/account";
import { closeModal, openModal } from "@/state/ui";
import { initialsOf, likesOf, personName, ratingOf, settingsOf } from "./debrief";
import { CommentMenu, useLongPress } from "./CommentMenu";
import { drawStrokes, FULL_CROP, renderMarkup, type Point } from "./markup";
import { ensureRoomImage, roomImageId, useMarkupUrl, useRoomPhotoUrl } from "./roomImages";
import { addComment, deleteComment, deletePhoto, likeComment, likePhoto, postMarkup, ratePhoto } from "./rooms";
import { useCurrentRoom } from "./roomStore";
import { closeRoomPhoto, PEN, resetRoomViewer, useRoomViewer } from "./viewer";

export const ratingLabel = ({ average, count }: RoomRating) =>
  count === 1
    ? t("Average {avg} stars from 1 rating", { avg: average.toFixed(1) })
    : t("Average {avg} stars from {n} ratings", { avg: average.toFixed(1), n: count });

/** The open photo, if it's still in the room. */
function useOpenPhoto(): { room: RoomSnapshot | null; photo: RoomPhoto | null } {
  const room = useCurrentRoom();
  const photoId = useRoomViewer((s) => s.photoId);
  return { room, photo: room?.photos.find((p) => p.id === photoId) ?? null };
}

/* ---------- The page ---------- */

export function RoomPhotoView() {
  const { room, photo } = useOpenPhoto();
  const me = useAccount((s) => s.user?.id);
  const url = useRoomPhotoUrl(photo?.id);
  const [viewing, setViewing] = useState<RoomComment | null>(null);

  // The full photo, kept for posting a marked-up copy.
  useEffect(() => {
    if (!url) return;
    let live = true;
    loadImage(url).then((img) => { if (live) useRoomViewer.setState({ image: img }); }, () => {});
    return () => { live = false; };
  }, [url]);

  if (!room || !photo) {
    return (
      <section className="ds-section ds-gap-sm">
        <p className="ds-text t-body-md c-variant">{t("This photo was taken down.")}</p>
        <div>
          <button type="button" className="ds-btn ds-btn-secondary" onClick={closeRoomPhoto}>{t("Back to Room")}</button>
        </div>
      </section>
    );
  }
  const isMine = photo.userId === me;

  return (
    <>
      <section className="ds-photo">
        <ViewerToolbar room={room} photo={photo} isMine={isMine} canAnalyze={Boolean(url)} />
        <PhotoStage photo={photo} url={url} name={personName(room, photo.userId)} canLike={!isMine} />
      </section>
      <StatsRow photo={photo} isMine={isMine} />
      {photo.note && (
        <section className="ds-section ds-gap-sm room-photo-note">
          <span className="t-label-lg c-on-surface">{personName(room, photo.userId)}</span>
          <p className="ds-text t-body-md c-variant">{photo.note}</p>
        </section>
      )}
      <Thread room={room} photo={photo} onView={setViewing} />
      {viewing && <MarkupView room={room} comment={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

/* ---------- The top bar while a photo is open ---------- */

/** Back to the room, who posted it and when, and (theirs or the host's to do) take it down. */
export function RoomPhotoHeader() {
  const { room, photo } = useOpenPhoto();
  const me = useAccount((s) => s.user?.id);
  const name = room && photo ? personName(room, photo.userId) : "";
  const mayDelete = Boolean(room && photo && (photo.userId === me || room.hostId === me));

  const takeDown = () => {
    if (!photo) return;
    openModal(
      <ConfirmDialog
        icon="delete"
        iconClass="ds-icon-error"
        title={t("Take down this photo?")}
        confirm={t("Delete for everyone")}
        danger
        onConfirm={async () => {
          closeModal();
          if (await deletePhoto(photo.id)) closeRoomPhoto();
        }}
      >
        <p className="ds-text t-body-md c-variant">{t("It comes out of the room for everyone, with its comments and likes.")}</p>
      </ConfirmDialog>,
      { alert: true, bare: true },
    );
  };

  return (
    <>
      <div className="ds-inline-sm topbar-lead">
        <button type="button" className="ds-btn ds-btn-ghost ds-btn-icon" aria-label={t("Back to Room")} onClick={closeRoomPhoto}>
          <MsIcon name="arrow-back" />
        </button>
        {room && photo && (
          <>
            <span className="room-photo-who t-label-sm" aria-hidden="true">{initialsOf(name)}</span>
            <span className="ds-col ds-gap-0 room-photo-by">
              <h1 id="screenTitle" className="topbar-title t-label-lg">{name}</h1>
              <span className="t-body-sm c-variant t-num">{formatTime(photo.ts)} · {room.code}</span>
            </span>
          </>
        )}
      </div>
      {mayDelete && (
        <button type="button" className="ds-btn ds-btn-danger ds-btn-icon" aria-label={t("Take down this photo")} title={t("Take down this photo")} onClick={takeDown}>
          <MsIcon name="delete" />
        </button>
      )}
    </>
  );
}

/* ---------- The toolbar strip and the photo ---------- */

/** Camera settings on the left; Save, Analyze, Undo and the Draw switch on the right. */
function ViewerToolbar({ room, photo, isMine, canAnalyze }: { room: RoomSnapshot; photo: RoomPhoto; isMine: boolean; canAnalyze: boolean }) {
  const drawing = useRoomViewer((s) => s.drawing);
  const strokes = useRoomViewer((s) => s.strokes.length);
  const settings = settingsOf(photo);
  // Someone else's shot keeps their name and photo, so a copy in the Album
  // still shows who took it.
  const author = () => (isMine ? null : { name: personName(room, photo.userId), image: room.people[photo.userId]?.image ?? null });
  return (
    <div className="ds-toolbar">
      <span className="t-body-sm t-mono c-variant t-num ds-toolbar-text">{settings || t("no camera data")}</span>
      <div className="ds-inline-tight">
        {canAnalyze && (
          <button
            type="button"
            className="ds-btn ds-btn-ghost ds-btn-icon"
            aria-label={t("Save to Reference Album")}
            title={t("Save to Reference Album")}
            onClick={async () => {
              await ensureRoomImage(photo.id);
              await addRoomPhotoToAlbum(roomImageId(photo.id), { exif: photo.exif, themeId: photo.themeId, author: author() });
            }}
          >
            <MsIcon name="bookmark" />
          </button>
        )}
        {canAnalyze && (
          <button
            type="button"
            className="ds-btn ds-btn-ghost ds-btn-icon"
            aria-label={t("Analyze this shot")}
            title={t("Analyze this shot")}
            onClick={async () => {
              await ensureRoomImage(photo.id);
              resetRoomViewer();
              openAnalysis({ imageId: roomImageId(photo.id), exif: photo.exif, author: author() }, "room");
            }}
          >
            <MsIcon name="image-search" />
          </button>
        )}
        <button
          type="button"
          className="ds-btn ds-btn-ghost ds-btn-icon"
          aria-label={t("Undo")}
          title={t("Undo")}
          disabled={!strokes}
          onClick={() => useRoomViewer.setState((s) => ({ strokes: s.strokes.slice(0, -1) }))}
        >
          <MsIcon name="undo" />
        </button>
        <button
          type="button"
          className={`ds-btn ds-btn-icon ds-draw${drawing ? " on" : ""}`}
          aria-label={t("Draw")}
          title={t("Draw")}
          aria-pressed={drawing}
          onClick={() => useRoomViewer.setState({ drawing: !drawing })}
        >
          <MsIcon name="edit" className={drawing ? "c-secondary" : undefined} />
        </button>
      </div>
    </div>
  );
}

/**
 * The photo edge to edge at its own shape, with the pen layer over it. With
 * Draw off, a double tap likes it (never unlikes) with a heart that pops up;
 * with Draw on, a finger draws instead.
 */
function PhotoStage({ photo, url, name, canLike }: { photo: RoomPhoto; url: string | null | undefined; name: string; canLike: boolean }) {
  const drawing = useRoomViewer((s) => s.drawing);
  const strokes = useRoomViewer((s) => s.strokes);
  const image = useRoomViewer((s) => s.image);
  const [burst, setBurst] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const penDown = useRef(false);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawStrokes(ctx, strokes, w, h);
  }, [strokes]);
  useLayoutEffect(redraw, [redraw, image]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redraw]);

  /** Where the pointer is, in fractions of the photo, kept on it. */
  const pointAt = (e: ReactPointerEvent): Point => {
    const box = stageRef.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) };
  };

  const down = (e: ReactPointerEvent) => {
    if (!drawing) return;
    penDown.current = true;
    const p = pointAt(e);
    useRoomViewer.setState((s) => ({ strokes: [...s.strokes, { color: PEN, points: [p] }] }));
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent) => {
    if (!penDown.current) return;
    const p = pointAt(e);
    useRoomViewer.setState((s) => {
      const last = s.strokes[s.strokes.length - 1];
      return last ? { strokes: [...s.strokes.slice(0, -1), { ...last, points: [...last.points, p] }] } : s;
    });
  };
  const up = () => { penDown.current = false; };

  const aspect = image ? `${image.naturalWidth} / ${image.naturalHeight}` : undefined;
  return (
    <div
      ref={stageRef}
      className={`room-photo-frame room-photo-stage${drawing ? " drawing" : ""}`}
      style={aspect ? { aspectRatio: aspect } : undefined}
      onDoubleClick={() => {
        if (drawing || !canLike) return;
        setBurst((n) => n + 1);
        if (!likesOf(photo).mine) void likePhoto(photo.id, true);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
      {url && <img className="detail-image" src={url} alt={t("Shared by {name}", { name })} draggable={false} />}
      <canvas
        ref={canvasRef}
        className="room-pen"
        aria-label={drawing ? t("Drawing layer") : undefined}
        aria-hidden={!drawing}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
      {burst > 0 && <span key={burst} className="room-like-burst" aria-hidden="true"><MsIcon name="favorite-fill" /></span>}
    </div>
  );
}

/* ---------- Likes, comments, stars ---------- */

/**
 * The heart and how many liked it (yours to tap on someone else's photo),
 * the comment count, and the stars on the right: tap them to rate someone
 * else's photo; your own shows only the totals.
 */
function StatsRow({ photo, isMine }: { photo: RoomPhoto; isMine: boolean }) {
  const likes = likesOf(photo);
  const rating = ratingOf(photo);
  const [pendingLike, setPendingLike] = useState<boolean | null>(null);
  const [picking, setPicking] = useState(false);
  const liked = pendingLike ?? likes.mine;
  const count = likes.count + (pendingLike === null ? 0 : (pendingLike ? 1 : 0) - (likes.mine ? 1 : 0));
  const totals = rating.count ? `★ ${rating.average.toFixed(1)} (${rating.count})` : t("No ratings yet");

  const heart = (
    <>
      <MsIcon name={liked ? "favorite-fill" : "favorite"} className="c-secondary" />
      <span className="t-label-lg t-mono t-num">{count}</span>
    </>
  );

  return (
    <>
      <section className="ds-section ds-section-tight ds-split room-stats">
        <div className="room-stats-left">
          {isMine ? (
            <span className="room-stat" aria-label={count === 1 ? t("1 like") : t("{n} likes", { n: count })}>{heart}</span>
          ) : (
            <button
              type="button"
              className="room-stat room-like"
              aria-label={t("Like this photo")}
              aria-pressed={liked}
              disabled={pendingLike !== null}
              onClick={async () => {
                setPendingLike(!liked);
                await likePhoto(photo.id, !liked);
                setPendingLike(null);
              }}
            >
              {heart}
            </button>
          )}
          <span className="room-stat" aria-label={photo.comments.length === 1 ? t("1 comment") : t("{n} comments", { n: photo.comments.length })}>
            <MsIcon name="chat-bubble" className="c-variant" />
            <span className="t-label-lg t-mono t-num">{photo.comments.length}</span>
          </span>
        </div>
        {isMine ? (
          <span className="room-rating-totals t-body-sm c-variant" aria-label={rating.count ? ratingLabel(rating) : undefined}>{totals}</span>
        ) : (
          <button
            type="button"
            className="room-rating-totals room-rate-open t-body-sm"
            aria-expanded={picking}
            aria-label={rating.count ? `${ratingLabel(rating)}. ${t("Rate this photo")}` : t("Rate this photo")}
            onClick={() => setPicking((p) => !p)}
          >
            {totals}
          </button>
        )}
      </section>
      {picking && !isMine && <RatePicker photo={photo} />}
    </>
  );
}

/** Five stars for someone else's photo; the same star again takes the rating back. */
function RatePicker({ photo }: { photo: RoomPhoto }) {
  const rating = ratingOf(photo);
  const [pending, setPending] = useState<number | null | undefined>(undefined);
  const mine = pending === undefined ? rating.mine : pending;

  const rate = async (n: number) => {
    const next = mine === n ? null : n;
    setPending(next);
    await ratePhoto(photo.id, next);
    setPending(undefined);
  };

  return (
    <section className="ds-section ds-section-tight ds-split room-rate">
      <span className="t-label-sm t-caps c-variant">{t("Rate this photo")}</span>
      <div className="room-rate-stars" role="radiogroup" aria-label={t("Rate this photo")}>
        {Array.from({ length: MAX_STARS }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            className={`room-rate-star${mine !== null && n <= mine ? " on" : ""}`}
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
    </section>
  );
}

/* ---------- The thread ---------- */

/** Every comment, oldest first; a marked-up copy shows at its own shape and opens full size. */
function Thread({ room, photo, onView }: { room: RoomSnapshot; photo: RoomPhoto; onView: (c: RoomComment) => void }) {
  const me = useAccount((s) => s.user?.id);
  const [held, setHeld] = useState<{ comment: RoomComment; el: HTMLElement } | null>(null);
  if (!photo.comments.length) {
    return (
      <section className="ds-section ds-gap-sm room-thread-empty">
        <span className="t-label-lg c-on-surface">{t("No comments yet")}</span>
        <p className="ds-text t-body-md c-variant">{t("Be the first to share feedback, or draw directly on the shot above.")}</p>
      </section>
    );
  }
  return (
    <section className="room-thread" aria-label={t("Comments")}>
      <ul className="ds-rows ds-list-flat">
        {photo.comments.map((c) => (
          <CommentRow
            key={c.id}
            room={room}
            comment={c}
            mine={c.userId === me}
            onView={() => onView(c)}
            onHold={(el) => setHeld({ comment: c, el })}
          />
        ))}
      </ul>
      <span id="comment-hold-hint" className="visually-hidden">{t("Press and hold for options")}</span>
      {held && (
        <CommentMenu
          anchor={held.el}
          onClose={() => setHeld(null)}
          onDelete={() => {
            setHeld(null);
            void deleteComment(held.comment.id);
          }}
        >
          <CommentBody room={room} comment={held.comment} />
        </CommentMenu>
      )}
    </section>
  );
}

/** One comment in the thread; my own open the Delete menu on a long press. */
function CommentRow({ room, comment, mine, onView, onHold }: {
  room: RoomSnapshot;
  comment: RoomComment;
  mine: boolean;
  onView: () => void;
  onHold: (el: HTMLElement) => void;
}) {
  const press = useLongPress(onHold, mine);
  return (
    <li
      className={`room-comment${mine ? " mine" : ""}`}
      tabIndex={mine ? 0 : undefined}
      aria-describedby={mine ? "comment-hold-hint" : undefined}
      {...press}
    >
      <CommentBody room={room} comment={comment} onView={onView} />
      <CommentLike comment={comment} />
    </li>
  );
}

/** The heart at a comment's end, with how many have liked it under it. */
function CommentLike({ comment }: { comment: RoomComment }) {
  const likes = comment.likes ?? { count: 0, mine: false };
  const [pending, setPending] = useState<boolean | null>(null);
  const liked = pending ?? likes.mine;
  const count = likes.count + (pending === null ? 0 : (pending ? 1 : 0) - (likes.mine ? 1 : 0));
  return (
    <button
      type="button"
      className={`room-comment-like${liked ? " on" : ""}`}
      aria-label={t("Like this comment")}
      aria-pressed={liked}
      disabled={pending !== null}
      data-track={liked ? "room.comment-like:off" : "room.comment-like:on"}
      onClick={async () => {
        setPending(!liked);
        await likeComment(comment.id, !liked);
        setPending(null);
      }}
    >
      <MsIcon name={liked ? "favorite-fill" : "favorite"} />
      {count > 0 && <span className="t-body-sm t-num">{count}</span>}
    </button>
  );
}

/** Who wrote it and when, the words, and a marked-up copy if there is one. */
function CommentBody({ room, comment, onView }: { room: RoomSnapshot; comment: RoomComment; onView?: () => void }) {
  const name = personName(room, comment.userId);
  return (
    <>
      <span className="room-comment-who t-label-sm" aria-hidden="true">{initialsOf(name)}</span>
      <div className="ds-col">
        <p className="ds-text room-comment-meta">
          <span className="t-label-sm c-on-surface">{name}</span> <span className="t-body-sm c-variant t-num">{formatTime(comment.ts)}</span>
        </p>
        {comment.text && <p className="ds-text room-comment-text t-body-md c-on-surface">{comment.text}</p>}
        {comment.image && <CommentImage room={room} comment={comment} onOpen={onView ?? (() => {})} />}
      </div>
    </>
  );
}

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
      {url ? <img src={url} alt="" /> : <span className="t-body-sm c-variant">{url === null ? t("Not available offline.") : t("Loading…")}</span>}
    </button>
  );
}

/** A marked-up copy over the whole screen. A tap anywhere, or Close, puts it away. */
function MarkupView({ room, comment, onClose }: { room: RoomSnapshot; comment: RoomComment; onClose: () => void }) {
  const url = useMarkupUrl(comment.id);
  const name = personName(room, comment.userId);
  return (
    <div className="room-markup-view" role="dialog" aria-label={t("{name}'s marked-up copy", { name })} onClick={onClose}>
      <button type="button" className="ds-btn ds-btn-secondary ds-btn-icon room-markup-view-close" aria-label={t("Close")} onClick={onClose}>
        <MsIcon name="close" />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
      {url && <img src={url} alt={t("{name}'s marked-up copy", { name })} />}
      <p className="room-markup-view-caption t-body-md">
        <strong>{name}</strong> {comment.text}
      </p>
    </div>
  );
}

/* ---------- The feedback box (in the dock) ---------- */

/**
 * The feedback box and Post. With a drawing on the photo, Post sends a
 * marked-up copy (the whole photo with the drawing) and the text as its
 * note; the photo itself never changes. Opening a photo never puts the
 * cursor here, so the keyboard stays down until someone taps the box.
 */
export function RoomComposer() {
  const { photo } = useOpenPhoto();
  const strokes = useRoomViewer((s) => s.strokes);
  const image = useRoomViewer((s) => s.image);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  if (!photo) return null;
  const canPost = !busy && (text.trim().length > 0 || (strokes.length > 0 && Boolean(image)));

  const post = async () => {
    if (!canPost) return;
    setBusy(true);
    let ok: boolean;
    if (strokes.length && image) {
      const canvas = renderMarkup(image, image.naturalWidth, image.naturalHeight, strokes, FULL_CROP, ROOM_MAX_DIM);
      let jpeg = await canvasToBlob(canvas, "image/jpeg", 0.85);
      if (jpeg.size > LIMITS.photoBytes) jpeg = await canvasToBlob(canvas, "image/jpeg", 0.7);
      ok = await postMarkup(photo.id, jpeg, canvas.width, canvas.height, text.trim());
    } else {
      ok = await addComment(photo.id, text);
    }
    setBusy(false);
    if (ok) {
      setText("");
      useRoomViewer.setState({ strokes: [], drawing: false });
    }
  };

  return (
    <form className="room-composer-dock" onSubmit={(e) => { e.preventDefault(); void post(); }}>
      <input
        type="text"
        className="ds-input"
        data-no-autofocus
        placeholder={t("Add feedback...")}
        aria-label={t("Add feedback")}
        maxLength={LIMITS.commentText}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="ds-btn ds-btn-ghost room-post" disabled={!canPost}>{t("Post")}</button>
    </form>
  );
}
