"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import { rgbToHex } from "@/lib/color";
import { t } from "@/lib/i18n/core";
import { exportBreakdownSheet } from "@/lib/sheet";
import { viewForPath } from "@/routes";
import { showToast } from "@/state/ui";
import { useAnalysis } from "./session";

/** The Analysis screen's file input, which the dock's Upload Photo opens. */
export const ANALYSIS_FILE_INPUT_ID = "analysis-file";

/** Renders the photo and its readouts into a downloadable summary sheet. */
async function downloadSummary(): Promise<void> {
  const { frame, exif } = useAnalysis.getState();
  if (!frame) { showToast(t("Load a photo first.")); return; }
  await exportBreakdownSheet({
    image: frame.image,
    colors: frame.palette.map((c) => rgbToHex(c.r, c.g, c.b)),
    bins: frame.hist.bins,
    exif,
  });
}

/** Analysis's dock above the tabs, while a photo is open: download the summary sheet, or pick another photo. */
export function AnalysisDock() {
  const view = viewForPath(usePathname());
  const hasPhoto = useAnalysis((s) => Boolean(s.frame));
  const [exporting, setExporting] = useState(false);
  if (view !== "analyze" || !hasPhoto) return null;

  return (
    <div className="analysis-dock">
      <button
        type="button"
        className="ds-btn ds-btn-secondary"
        aria-label={t("Download Summary")}
        disabled={exporting}
        onClick={async () => {
          setExporting(true);
          try { await downloadSummary(); } finally { setExporting(false); }
        }}
      >
        <MsIcon name="download" className="c-secondary" />
        <span>{t("Summary")}</span>
      </button>
      <button type="button" className="ds-btn ds-btn-primary" onClick={() => document.getElementById(ANALYSIS_FILE_INPUT_ID)?.click()}>
        <MsIcon name="upload" />
        <span>{t("Upload Photo")}</span>
      </button>
    </div>
  );
}
