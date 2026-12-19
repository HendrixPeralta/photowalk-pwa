"use client";

import { Fragment, useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "@/components/icons/Icon";
import type { IconName } from "@/components/icons/sprite";
import { useRedrawOnResize } from "@/components/useRedrawOnResize";
import { ToolHelpButton } from "@/features/toolhelp/ToolHelp";
import { DISPLAY_MAX_DIM, FLIPPABLE_OVERLAYS, OVERLAY_TYPES, ROTATABLE_OVERLAYS } from "@/lib/analysis/constants";
import { ShareImageModal, type ShareChoice } from "@/features/share/ShareImageModal";
import { drawGuides } from "@/lib/analysis/drawGuides";
import { rgbToHex } from "@/lib/color";
import type { Exif } from "@/lib/exif";
import { t } from "@/lib/i18n/core";
import { navigate } from "@/lib/nav";
import { photoFile, photoWithGuideFile } from "@/lib/shareImages";
import { renderBreakdownSheet } from "@/lib/sheet";
import type { Overlay, OverlayType } from "@/state/types";
import { closeModal, openModal, showToast } from "@/state/ui";
import {
  flipOverlay, rotateOverlay, saveToAlbum, setOverlayType, toneCurve, useAnalysis,
} from "./session";
import { TONE_CURVE_FILTER_ID } from "./AdvancedTools";
import { usePanZoom } from "./usePanZoom";

/** The size the photo is drawn at: big enough that zooming in shows real detail. */
function displaySize(image: HTMLImageElement): { w: number; h: number } {
  const scale = Math.min(1, DISPLAY_MAX_DIM / Math.max(image.naturalWidth, image.naturalHeight));
  return {
    w: Math.max(1, Math.round(image.naturalWidth * scale)),
    h: Math.max(1, Math.round(image.naturalHeight * scale)),
  };
}

/** Draws `image` onto `canvas` (and sizes `overlay` to match). */
function paint(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, image: HTMLImageElement): void {
  const { w, h } = displaySize(image);
  canvas.width = w;
  canvas.height = h;
  overlay.width = w;
  overlay.height = h;
  canvas.getContext("2d")!.drawImage(image, 0, 0, w, h);
}

const overlayLabel = (type: OverlayType): string => {
  switch (type) {
    case "none": return t("No Guide");
    case "thirds": return t("Rule of Thirds");
    case "golden": return t("Golden Ratio");
    case "golden-triangles": return t("Golden Triangles");
    case "spiral-section": return t("Spiral Section");
    case "golden-spiral": return t("Golden Spiral");
  }
};

interface PaneRefs {
  imageRef: RefObject<HTMLCanvasElement | null>;
  overlayRef: RefObject<HTMLCanvasElement | null>;
  /** Opens the file picker for a different photo. */
  onUpload: () => void;
}

/**
 * The guide controls, then your photo with the guide over it and the
 * reference beside it in compare mode.
 */
export function PhotoPanes({ imageRef, overlayRef, onUpload }: PaneRefs) {
  const frame = useAnalysis((s) => s.frame)!;
  const overlay = useAnalysis((s) => s.overlay);
  const exif = useAnalysis((s) => s.exif);
  const compare = useAnalysis((s) => s.compare);
  // Re-render on tone curve changes: the preview's filter follows the curve.
  useAnalysis((s) => s.curveVersion);
  const stackRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  const redrawGuides = useCallback(() => {
    if (overlayRef.current) drawGuides(overlayRef.current, overlay);
  }, [overlayRef, overlay]);

  const { fit } = usePanZoom(stackRef, innerRef, overlayRef, redrawGuides);

  // A new photo: draw it, start unzoomed.
  useLayoutEffect(() => {
    if (imageRef.current && overlayRef.current) paint(imageRef.current, overlayRef.current, frame.image);
    fit();
  }, [frame, imageRef, overlayRef, fit]);
  useLayoutEffect(redrawGuides, [redrawGuides, frame]);
  useRedrawOnResize(overlayRef, redrawGuides);

  const { w, h } = displaySize(frame.image);
  // A straight curve drops the filter entirely, keeping the preview bit-exact.
  const curved = !toneCurve.isIdentity();

  return (
    <>
      <GuideControls overlay={overlay} onUpload={onUpload} />

      <div className="compare-strip">
        <div className="compare-pane">
          <p className="compare-label">{t("Yours")}</p>
          <div className="canvas-stack" ref={stackRef} style={{ aspectRatio: `${w} / ${h}` }}>
            <div className="canvas-inner" ref={innerRef}>
              <canvas ref={imageRef} style={curved ? { filter: `url(#${TONE_CURVE_FILTER_ID})` } : undefined} />
              <canvas ref={overlayRef} />
            </div>
          </div>
          {/* The exposure sits with the frame, the way it is engraved on a camera. */}
          <ShotStrip exif={exif} />
        </div>
        {compare && <ReferencePane image={compare.image} overlay={overlay} />}
      </div>
    </>
  );
}

function ReferencePane({ image, overlay }: { image: HTMLImageElement; overlay: Overlay }) {
  const imageRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const redraw = useCallback(() => {
    if (overlayRef.current) drawGuides(overlayRef.current, overlay);
  }, [overlay]);

  useLayoutEffect(() => {
    if (imageRef.current && overlayRef.current) paint(imageRef.current, overlayRef.current, image);
  }, [image]);
  useLayoutEffect(redraw, [redraw, image]);
  useRedrawOnResize(overlayRef, redraw);

  const { w, h } = displaySize(image);
  return (
    <div className="compare-pane">
      <p className="compare-label">{t("Reference")}</p>
      <div className="canvas-stack" style={{ aspectRatio: `${w} / ${h}` }}>
        <canvas ref={imageRef} />
        <canvas ref={overlayRef} />
      </div>
    </div>
  );
}

/**
 * Aperture, shutter and ISO, then lens and camera: values only, read as one
 * line. Every slot shows even when the file didn't record it, so the strip
 * keeps its shape, and a missing value reads as "not in this file" (screenshots
 * and messaging apps strip it) rather than as the app having nothing to say.
 */
function ShotStrip({ exif }: { exif: Exif | null }) {
  const camera = [exif?.make, exif?.model].filter(Boolean).join(" ") || undefined;
  const line = (values: (string | undefined)[]) =>
    values.map((value, i) => (
      <Fragment key={i}>
        {i > 0 && <i className="shot-sep" aria-hidden="true" />}
        {value ? <span>{value}</span> : <span className="shot-missing" title={t("Not recorded in this file")}>--</span>}
      </Fragment>
    ));

  return (
    <div className="shot-strip">
      <p className="shot-line shot-exposure">
        {line([exif?.aperture, exif?.shutter, exif?.iso])}
        <ToolHelpButton tool="composition" label={t("About composition guides")} />
      </p>
      <p className="shot-line shot-gear">{line([exif?.focalLength, camera])}</p>
    </div>
  );
}

function GuideControls({ overlay, onUpload }: { overlay: Overlay; onUpload: () => void }) {
  const updating = useAnalysis((s) => Boolean(s.albumItemId));

  return (
    <div className="overlay-controls guide-controls">
      <label className="visually-hidden" htmlFor="overlaySelect">{t("Composition guide")}</label>
      <select
        id="overlaySelect"
        className="chip-select"
        value={overlay.type}
        onChange={(e) => setOverlayType(e.target.value as OverlayType)}
        data-track="analysis.guide"
      >
        {OVERLAY_TYPES.map((type) => <option key={type} value={type}>{overlayLabel(type)}</option>)}
      </select>
      {ROTATABLE_OVERLAYS.includes(overlay.type) && (
        <IconChip name="rotate" label={t("Rotate")} track="analysis.guide-rotate" onClick={rotateOverlay} />
      )}
      <IconChip
        name="bookmark"
        label={updating ? t("Update Reference") : t("Save to Reference Album")}
        className="chip-btn-push"
        track={updating ? "analysis.save-reference:update" : "analysis.save-reference"}
        onClick={() => openModal(<SaveTagsModal updating={updating} />)}
      />
      <IconChip name="share" label={t("Share to Room")} track="analysis.share-room" onClick={shareToRoom} />
      <IconChip name="send" label={t("Share to apps")} track="analysis.share-apps" onClick={shareToApps} />
      <IconChip name="upload" label={t("Upload New Photo")} track="analysis.upload" onClick={onUpload} />
      {FLIPPABLE_OVERLAYS.includes(overlay.type) && <IconChip name="swap" label={t("Flip")} track="analysis.guide-flip" onClick={flipOverlay} />}
    </div>
  );
}

function shareToRoom(): void {
  navigate("share");
  showToast(t("Upload this photo to share it with your room."));
}

/** The open photo to other apps: as it is, with the guide drawn on, or as the breakdown sheet. */
function shareToApps(): void {
  const { frame, exif, overlay } = useAnalysis.getState();
  if (!frame) return;
  const choices: ShareChoice[] = [
    { key: "photo", label: t("Photo"), icon: "image-plus", build: () => photoFile(frame.image) },
  ];
  if (overlay.type !== "none") {
    choices.push({ key: "guide", label: t("With guide"), icon: "grid", build: () => photoWithGuideFile(frame.image, overlay) });
  }
  choices.push({
    key: "breakdown",
    label: t("Breakdown"),
    icon: "palette",
    build: () => renderBreakdownSheet({
      image: frame.image,
      colors: frame.palette.map((c) => rgbToHex(c.r, c.g, c.b)),
      bins: frame.hist.bins,
      exif,
    }),
  });
  openModal(<ShareImageModal choices={choices} />);
}

function IconChip({ name, label, className, disabled, track, onClick }: {
  name: IconName; label: string; className?: string; disabled?: boolean; track: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`chip-btn chip-btn-icon ${className ?? ""}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      data-track={track}
      onClick={onClick}
    >
      <Icon name={name} />
    </button>
  );
}

/** Asks for tags before the photo goes into the Reference Album. */
function SaveTagsModal({ updating }: { updating: boolean }) {
  const [tags, setTags] = useState(() => useAnalysis.getState().tags);
  const [saving, setSaving] = useState(false);
  const inputId = useId();

  const save = async () => {
    setSaving(true);
    useAnalysis.setState({ tags });
    try { await saveToAlbum(); } finally { setSaving(false); }
    closeModal();
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h3>{updating ? t("Update Reference") : t("Save to Reference Album")}</h3>
      <label className="visually-hidden" htmlFor={inputId}>{t("Tags")}</label>
      <input
        id={inputId}
        type="text"
        className="text-input"
        placeholder={t("Tags, comma separated (e.g. bridge, sunset)")}
        value={tags}
        onChange={(e) => setTags(e.target.value)}
        autoFocus
      />
      <div className="theme-actions theme-actions-row">
        <button type="button" className="btn btn-ghost" onClick={closeModal}>{t("Cancel")}</button>
        <button type="submit" className="btn btn-primary" disabled={saving}>{t("Save")}</button>
      </div>
    </form>
  );
}
