"use client";

// Marks up a room photo as feedback: draw on it with a pen (a few colours,
// undo) and crop it (free, or 1:1, 4:5, 16:9). Posting makes a separate copy,
// the crop with the drawing on it, and posts it as a comment on the photo.
// The photo itself is never changed. Opened from the photo's sheet, and back
// to it on Cancel, on close, or once the copy is posted.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Icon } from "@/components/icons/Icon";
import { t } from "@/lib/i18n/core";
import { canvasToBlob, loadImage } from "@/lib/image";
import { LIMITS, ROOM_MAX_DIM } from "@/lib/rooms/protocol";
import { closeModal, openModal } from "@/state/ui";
import {
  CROP_RATIOS, cropForRatio, dragCorner, drawStrokes, FULL_CROP, isFullCrop, moveCrop, PEN_COLORS, renderMarkup,
  type Corner, type CropRect, type Point, type Stroke,
} from "./markup";
import { RoomPhotoSheet } from "./RoomPhotoSheet";
import { useRoomPhotoUrl } from "./roomImages";
import { postMarkup } from "./rooms";
import { useCurrentRoom } from "./roomStore";

type Tool = "draw" | "crop";

const COLOR_NAMES: Record<(typeof PEN_COLORS)[number], string> = {
  "#ff3b30": "Red",
  "#ffcc00": "Yellow",
  "#ffffff": "White",
  "#0a84ff": "Blue",
};

const CORNERS: readonly Corner[] = ["nw", "ne", "sw", "se"];

/** Opens the editor for a room photo; closing it goes back to the photo. */
export function openMarkupEditor(photoId: string): void {
  openModal(<MarkupEditor photoId={photoId} />, { onClose: () => openModal(<RoomPhotoSheet photoId={photoId} />) });
}

/** What a pointer is doing on the stage, from press to release. */
type Gesture =
  | { kind: "draw" }
  | { kind: "corner"; corner: Corner }
  | { kind: "move"; from: Point; start: CropRect };

export function MarkupEditor({ photoId }: { photoId: string }) {
  const room = useCurrentRoom();
  const photo = room?.photos.find((p) => p.id === photoId);
  const url = useRoomPhotoUrl(photo?.id);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [tool, setTool] = useState<Tool>("draw");
  const [color, setColor] = useState<string>(PEN_COLORS[0]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [crop, setCrop] = useState<CropRect>(FULL_CROP);
  const [ratio, setRatio] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [posting, setPosting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);

  useEffect(() => {
    if (!url) return;
    let live = true;
    loadImage(url).then((img) => { if (live) setImage(img); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [url]);

  const width = image?.naturalWidth ?? 0;
  const height = image?.naturalHeight ?? 0;
  const aspect = width && height ? width / height : 1;

  // The photo with the strokes on it, at the photo's own size; CSS fits it to the screen.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0, width, height);
    drawStrokes(ctx, strokes, width, height);
  }, [image, strokes, width, height]);

  if (!room || !photo) return <p className="muted">{t("This photo was taken down.")}</p>;

  /** Where the pointer is, in fractions of the photo, kept on it. */
  const pointAt = (e: ReactPointerEvent): Point => {
    const box = stageRef.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - box.left) / box.width), y: clamp((e.clientY - box.top) / box.height) };
  };

  const down = (e: ReactPointerEvent) => {
    if (!image || posting || gesture.current) return;
    const p = pointAt(e);
    const target = e.target as HTMLElement;
    if (tool === "draw") {
      gesture.current = { kind: "draw" };
      setStrokes((s) => [...s, { color, points: [p] }]);
    } else if (target.dataset.corner) {
      gesture.current = { kind: "corner", corner: target.dataset.corner as Corner };
    } else if (target.closest(".markup-crop")) {
      gesture.current = { kind: "move", from: p, start: crop };
    } else {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const move = (e: ReactPointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const p = pointAt(e);
    if (g.kind === "draw") {
      setStrokes((s) => {
        const last = s[s.length - 1];
        return [...s.slice(0, -1), { ...last, points: [...last.points, p] }];
      });
    } else if (g.kind === "corner") {
      setCrop((c) => dragCorner(c, g.corner, p, ratio, aspect));
    } else {
      setCrop(moveCrop(g.start, p.x - g.from.x, p.y - g.from.y));
    }
  };

  const up = () => { gesture.current = null; };

  const pickRatio = (next: number | null) => {
    setRatio(next);
    setCrop((c) => cropForRatio(c, next, aspect));
  };

  const changed = strokes.length > 0 || !isFullCrop(crop);

  const post = async () => {
    if (!image || !changed) return;
    setPosting(true);
    const canvas = renderMarkup(image, width, height, strokes, crop, ROOM_MAX_DIM);
    let jpeg = await canvasToBlob(canvas, "image/jpeg", 0.85);
    if (jpeg.size > LIMITS.photoBytes) jpeg = await canvasToBlob(canvas, "image/jpeg", 0.7);
    const ok = await postMarkup(photo.id, jpeg, canvas.width, canvas.height, note);
    setPosting(false);
    // Back to the photo with its comments open, where the copy now is.
    if (ok) openModal(<RoomPhotoSheet photoId={photo.id} initialSheet="half" />);
  };

  return (
    <div className="markup">
      <h3>{t("Mark up")}</h3>
      <p className="hint">{t("Draw on the photo or crop it. A copy is posted as a comment; the photo itself doesn't change.")}</p>

      <div className="segmented" role="group" aria-label={t("Markup tool")}>
        <button type="button" className={`segment${tool === "draw" ? " active" : ""}`} aria-pressed={tool === "draw"} onClick={() => setTool("draw")}>
          {t("Draw")}
        </button>
        <button type="button" className={`segment${tool === "crop" ? " active" : ""}`} aria-pressed={tool === "crop"} onClick={() => setTool("crop")}>
          {t("Crop")}
        </button>
      </div>

      <div className="markup-frame">
        {failed || url === null ? (
          <p className="muted">{t("This photo couldn't be loaded. Check your connection and try again.")}</p>
        ) : (
          <div
            ref={stageRef}
            className={`markup-stage is-${tool}`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            <canvas ref={canvasRef} className="markup-canvas" role="img" aria-label={t("The photo, with your markup")} />
            {image && (
              <div
                className="markup-crop"
                style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` }}
              >
                {tool === "crop" && CORNERS.map((c) => (
                  <span key={c} className={`markup-handle is-${c}`} data-corner={c} aria-hidden="true" />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {tool === "draw" ? (
        <div className="markup-tools">
          <div className="markup-colors" role="radiogroup" aria-label={t("Pen colour")}>
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={t(COLOR_NAMES[c])}
                className={`markup-color${color === c ? " active" : ""}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          <button
            type="button"
            className="chip-btn chip-btn-icon chip-btn-push"
            aria-label={t("Undo")}
            title={t("Undo")}
            disabled={!strokes.length}
            onClick={() => setStrokes((s) => s.slice(0, -1))}
          >
            <Icon name="undo" />
          </button>
        </div>
      ) : (
        <div className="markup-tools" role="group" aria-label={t("Crop shape")}>
          {CROP_RATIOS.map((r) => (
            <button
              key={r.label}
              type="button"
              className={`chip-btn${ratio === r.ratio ? " active" : ""}`}
              aria-pressed={ratio === r.ratio}
              onClick={() => pickRatio(r.ratio)}
            >
              {r.ratio === null ? t("Free") : r.label}
            </button>
          ))}
          <button
            type="button"
            className="chip-btn chip-btn-icon chip-btn-push"
            aria-label={t("Reset crop")}
            title={t("Reset crop")}
            disabled={isFullCrop(crop)}
            onClick={() => { setRatio(null); setCrop(FULL_CROP); }}
          >
            <Icon name="reset" />
          </button>
        </div>
      )}

      <input
        type="text"
        className="text-input markup-note"
        data-no-autofocus
        placeholder={t("Add a note (optional)")}
        aria-label={t("Add a note (optional)")}
        maxLength={LIMITS.commentText}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />

      <div className="theme-actions theme-actions-row">
        <button type="button" className="btn btn-ghost" onClick={closeModal} disabled={posting}>{t("Cancel")}</button>
        <button type="button" className="btn btn-primary" onClick={() => void post()} disabled={!image || !changed || posting}>
          {posting ? t("Posting…") : t("Post markup")}
        </button>
      </div>
    </div>
  );
}
