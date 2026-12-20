"use client";

import { Fragment, useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Popover } from "@/components/Popover";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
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
}

/**
 * The toolbar strip (guide picker; save, share, send to room, export), your
 * photo edge to edge with the guide over it (and the reference beside it in
 * compare mode), then the exposure strip.
 */
export function PhotoPanes({ imageRef, overlayRef }: PaneRefs) {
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
    <section className="ds-photo">
      <GuideToolbar overlay={overlay} />

      {/* Edge to edge, at the photo's own shape: a crop would misplace the guide. */}
      <div className={`compare-strip${compare ? " ds-compare" : ""}`}>
        <div className="compare-pane">
          {compare && <p className="compare-label t-label-sm t-caps c-variant">{t("Yours")}</p>}
          <div className="canvas-stack" ref={stackRef} style={{ aspectRatio: `${w} / ${h}` }}>
            <div className="canvas-inner" ref={innerRef}>
              <canvas ref={imageRef} style={curved ? { filter: `url(#${TONE_CURVE_FILTER_ID})` } : undefined} />
              <canvas ref={overlayRef} />
            </div>
          </div>
        </div>
        {compare && <ReferencePane image={compare.image} overlay={overlay} />}
      </div>

      {/* The exposure sits with the frame, the way it is engraved on a camera. */}
      <ShotStrip exif={exif} />
    </section>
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
      <p className="compare-label t-label-sm t-caps c-variant">{t("Reference")}</p>
      <div className="canvas-stack" style={{ aspectRatio: `${w} / ${h}` }}>
        <canvas ref={imageRef} />
        <canvas ref={overlayRef} />
      </div>
    </div>
  );
}

/**
 * Aperture, shutter and ISO (amber dots between), then lens and camera, with
 * Learn more on composition guides on the right. Every slot shows even when
 * the file didn't record it, so the strip keeps its shape, and a missing value
 * reads as "not in this file" (screenshots and messaging apps strip it).
 */
function ShotStrip({ exif }: { exif: Exif | null }) {
  const camera = [exif?.make, exif?.model].filter(Boolean).join(" ") || undefined;
  const line = (values: (string | undefined)[], dot: string) =>
    values.map((value, i) => (
      <Fragment key={i}>
        {i > 0 && <span className={dot} aria-hidden="true"> · </span>}
        {value ? <span>{value}</span> : <span className="shot-missing" title={t("Not recorded in this file")}>--</span>}
      </Fragment>
    ));

  return (
    <div className="ds-exif">
      <div className="ds-col">
        <p className="shot-exposure ds-text t-mono-md c-on-surface t-num">{line([exif?.aperture, exif?.shutter, exif?.iso], "c-secondary")}</p>
        <p className="shot-gear ds-text t-body-sm c-variant">{line([exif?.focalLength, camera], "")}</p>
      </div>
      <ToolHelpButton tool="composition" label={t("About composition guides")} redesign />
    </div>
  );
}

/**
 * The strip over the photo: the composition guide as a picker, Rotate or Flip
 * when the guide has them, then save, share (or download) and send to room.
 */
function GuideToolbar({ overlay }: { overlay: Overlay }) {
  const updating = useAnalysis((s) => Boolean(s.albumItemId));

  return (
    <div className="ds-toolbar">
      <div className="ds-inline ds-toolbar-left">
        <GuidePicker type={overlay.type} />
        {ROTATABLE_OVERLAYS.includes(overlay.type) && <ToolIcon name="rotate-right" label={t("Rotate")} track="analysis.guide-rotate" onClick={rotateOverlay} />}
        {FLIPPABLE_OVERLAYS.includes(overlay.type) && <ToolIcon name="swap-horiz" label={t("Flip")} track="analysis.guide-flip" onClick={flipOverlay} />}
      </div>
      <div className="ds-inline-tight">
        <ToolIcon
          name="bookmark"
          label={updating ? t("Update Reference") : t("Save to Reference Album")}
          track={updating ? "analysis.save-reference:update" : "analysis.save-reference"}
          onClick={() => openModal(<SaveTagsModal updating={updating} />)}
        />
        <ToolIcon name="share" label={t("Share to apps")} track="analysis.share-apps" onClick={shareToApps} />
        <ToolIcon name="near-me" label={t("Share to Room")} track="analysis.share-room" onClick={shareToRoom} />
      </div>
    </div>
  );
}

/** The guide's name as a button; it opens a menu of every guide, the one in use checked. */
function GuidePicker({ type }: { type: OverlayType }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      menuClassName="guide-menu"
      anchor={
        <button
          type="button"
          className="ds-guide"
          aria-label={t("Composition guide: {guide}", { guide: overlayLabel(type) })}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <MsIcon name="grid-on" className="c-secondary" />
          <span className="ds-guide-label t-label-lg">{overlayLabel(type)}</span>
          <MsIcon name="expand-more" className="c-variant" />
        </button>
      }
    >
      <p className="filter-menu-title">{t("Composition guide")}</p>
      {OVERLAY_TYPES.map((v) => (
        <button
          key={v}
          type="button"
          role="menuitemradio"
          aria-checked={v === type}
          className="filter-menu-item"
          autoFocus={v === type}
          data-track={`analysis.guide:${v}`}
          onClick={() => {
            setOverlayType(v);
            setOpen(false);
          }}
        >
          <span>{overlayLabel(v)}</span>
          {v === type && <MsIcon name="check" />}
        </button>
      ))}
    </Popover>
  );
}

/** The toolbar's quiet icon button. */
function ToolIcon({ name, label, track, onClick }: { name: SymbolName; label: string; track: string; onClick: () => void }) {
  return (
    <button type="button" className="ds-btn ds-btn-ghost ds-btn-icon" aria-label={label} title={label} data-track={track} onClick={onClick}>
      <MsIcon name={name} />
    </button>
  );
}

function shareToRoom(): void {
  navigate("share");
  showToast(t("Upload this photo to share it with your room."));
}

/**
 * The open photo as it is, with the guide drawn on, or as the breakdown
 * sheet: to other apps through the share sheet, or saved to the device.
 */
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
