"use client";

import { Fragment, useId, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { useThumbUrl } from "@/components/useImageUrl";
import { t } from "@/lib/i18n/core";
import { useAppStore } from "@/state/appStore";
import type { Frame } from "@/state/types";
import { closeModal, openModal } from "@/state/ui";
import { removeFrame, setFrameLabel } from "./actions";
import { ShareFramesModal } from "./ShareFrames";

function exifRows(frame: Frame): [string, string][] {
  const exif = frame.exif;
  if (!exif) return [];
  const rows: [string, string | undefined][] = [
    [t("Camera"), [exif.make, exif.model].filter(Boolean).join(" ")],
    [t("Focal"), exif.focalLength],
    [t("Aperture"), exif.aperture],
    [t("Shutter"), exif.shutter],
    [t("ISO"), exif.iso],
  ];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

/**
 * One logged photo: a short label, its camera data, or remove it from the walk.
 * Opened from the all-photos grid (`fromAll`), it goes back there when done.
 */
export function FrameSheetModal({ frameId, fromAll = false }: { frameId: string; fromAll?: boolean }) {
  const frame = useAppStore((s) => s.activeWalk?.frames?.find((f) => f.id === frameId));
  const [label, setLabel] = useState(frame?.label ?? "");
  const url = useThumbUrl(frame?.imageId);
  const labelId = useId();
  if (!frame) return null;

  const rows = exifRows(frame);
  const done = () => {
    if (fromAll && (useAppStore.getState().activeWalk?.frames?.length ?? 0) > 0) openModal(<WalkPhotosModal />);
    else closeModal();
  };

  return (
    <>
      <h3>{t("Frame #{n}", { n: frame.index })}</h3>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
      {url && <img className="detail-image" src={url} alt="" />}
      <div className="field-row">
        <label htmlFor={labelId}>{t("Label")}</label>
        <input
          id={labelId}
          type="text"
          className="text-input"
          maxLength={24}
          placeholder={t("Rim, Portal, Vector…")}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      {rows.length ? (
        <dl className="exif-list">
          {rows.map(([field, value]) => (
            <Fragment key={field}>
              <dt>{field}</dt>
              <dd>{value}</dd>
            </Fragment>
          ))}
        </dl>
      ) : (
        <p className="muted">{t("No EXIF in this file.")}</p>
      )}
      <div className="theme-actions">
        <button
          type="button"
          className="btn btn-accent btn-block"
          onClick={() => {
            setFrameLabel(frame.id, label);
            done();
          }}
        >
          {t("Save label")}
        </button>
        <button
          type="button"
          className="btn btn-danger"
          aria-label={t("Delete photo")}
          title={t("Delete photo")}
          onClick={() => {
            removeFrame(frame.id);
            done();
          }}
        >
          <Icon name="trash" />
        </button>
      </div>
    </>
  );
}

/** Every photo logged on the walk so far, not only the newest three. Tap one to label or remove it. */
export function WalkPhotosModal() {
  const frames = useAppStore((s) => s.activeWalk?.frames);
  if (!frames?.length) return null;
  return (
    <>
      <h3>{t("Photos on this walk")}</h3>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        data-track="live.share-photos"
        onClick={() => openModal(<ShareFramesModal frames={frames} back={() => openModal(<WalkPhotosModal />)} />)}
      >
        {t("Share or save")}
      </button>
      <div className="album-grid">
        {frames.map((frame) => <WalkPhotoThumb key={frame.id} frame={frame} />)}
      </div>
    </>
  );
}

function WalkPhotoThumb({ frame }: { frame: Frame }) {
  const url = useThumbUrl(frame.imageId);
  return (
    <button
      type="button"
      className="album-thumb"
      aria-label={t("Frame #{n}", { n: frame.index })}
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
      onClick={() => openModal(<FrameSheetModal frameId={frame.id} fromAll />)}
    >
      <span className="album-thumb-tag">#{frame.index}</span>
    </button>
  );
}
