"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import type { IconName } from "@/components/icons/sprite";
import { t } from "@/lib/i18n/core";
import { canShareFiles, downloadFile, shareOrDownload } from "@/lib/share";
import { closeModal, showToast } from "@/state/ui";

interface Built { file: File; url: string }

export interface ShareChoice {
  key: string;
  label: string;
  icon: IconName;
  /** Builds the image this choice shares. Called once, when it's first picked. */
  build: () => Promise<File>;
}

/**
 * Shares one photo to other apps (Instagram, LINE, Messages…) through the
 * phone's share sheet, as whichever version the person picks, with a preview
 * of exactly what will be sent. Without a share sheet (most desktops) the
 * same button downloads it. `back` reopens whatever this was opened from.
 * In "download" mode (Export) it never offers the share sheet: the picked
 * version is saved to the device.
 */
export function ShareImageModal({ choices, back, mode = "share" }: {
  choices: readonly ShareChoice[];
  back?: () => void;
  mode?: "share" | "download";
}) {
  const exporting = mode === "download";
  const [canShare] = useState(() => !exporting && canShareFiles());
  const [key, setKey] = useState(choices[0]?.key);
  // The share sheet only opens straight from a tap, so each version is built
  // as soon as it's picked rather than after the tap.
  const [built, setBuilt] = useState<ReadonlyMap<string, Built | null>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const current = key ? built.get(key) : undefined;
  const file = current?.file;

  useEffect(() => {
    const choice = choices.find((c) => c.key === key);
    if (!choice || built.has(choice.key)) return;
    let live = true;
    choice.build().then(
      (f) => {
        if (live) setBuilt((prev) => new Map(prev).set(choice.key, { file: f, url: URL.createObjectURL(f) }));
      },
      (err: unknown) => {
        console.warn("PhotoEYE: could not build the image to share.", err);
        if (live) setBuilt((prev) => new Map(prev).set(choice.key, null));
      },
    );
    return () => { live = false; };
  }, [choices, key, built]);

  // The previews' object URLs go when the sheet does.
  const urls = useRef<string[]>([]);
  useEffect(() => {
    urls.current = [...built.values()].flatMap((b) => (b ? [b.url] : []));
  }, [built]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const done = () => (back ? back() : closeModal());

  const share = () => {
    if (!file) return;
    if (exporting) {
      downloadFile(file, file.name);
      showToast(t("Saved to your downloads."));
      done();
      return;
    }
    setBusy(true);
    // Nothing is awaited before this: the tap has to still count when it runs.
    void shareOrDownload(file).then((outcome) => {
      setBusy(false);
      if (outcome === "shared") done();
      else if (outcome === "downloaded") {
        showToast(t("Saved to your downloads."));
        done();
      } else if (outcome === "failed") showToast(t("Couldn't open the share sheet. Please try again."));
    });
  };

  return (
    <>
      <h3>{exporting ? t("Export") : t("Share to apps")}</h3>
      {choices.length > 1 && (
        <div className="segmented share-mode" role="group" aria-label={t("Share as")}>
          {choices.map((c) => (
            <button
              key={c.key}
              type="button"
              className={`segment${c.key === key ? " active" : ""}`}
              aria-pressed={c.key === key}
              disabled={busy}
              onClick={() => setKey(c.key)}
            >
              <Icon name={c.icon} />
              {c.label}
            </button>
          ))}
        </div>
      )}
      <p className="hint share-hint">
        {exporting
          ? t("Saves the picked version to this device.")
          : canShare
            ? t("Opens your phone's share sheet, so you can post it to Instagram or send it in any app.")
            : t("This browser can't share to apps, so the photo is downloaded instead.")}
      </p>

      <div className="share-preview">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
        {current ? <img className="detail-image" src={current.url} alt={t("What will be shared")} />
          : <p className="hint">{current === null ? t("Couldn't prepare this photo. Please try again.") : t("Getting the photo ready…")}</p>}
      </div>

      <div className="theme-btn-row share-actions">
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={done}>
          {back ? t("Back") : t("Cancel")}
        </button>
        <button type="button" className="btn btn-accent share-send" disabled={!file || busy} onClick={share}>
          <Icon name={canShare ? "send" : "download"} />
          {busy ? t("Sharing…") : canShare ? t("Share") : t("Download")}
        </button>
      </div>
    </>
  );
}
