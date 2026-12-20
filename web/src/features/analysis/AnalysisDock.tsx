"use client";

import { usePathname } from "next/navigation";
import { MsIcon } from "@/components/icons/MsIcon";
import { t } from "@/lib/i18n/core";
import { viewForPath } from "@/routes";
import { useAnalysis } from "./session";

/** The Analysis screen's file input, which the dock's Upload Photo opens. */
export const ANALYSIS_FILE_INPUT_ID = "analysis-file";

/** Analysis's dock above the tabs, while a photo is open: pick another photo. */
export function AnalysisDock() {
  const view = viewForPath(usePathname());
  const hasPhoto = useAnalysis((s) => Boolean(s.frame));
  if (view !== "analyze" || !hasPhoto) return null;

  return (
    <div className="analysis-dock">
      <button type="button" className="ds-btn ds-btn-primary" data-track="analysis.upload" onClick={() => document.getElementById(ANALYSIS_FILE_INPUT_ID)?.click()}>
        <MsIcon name="upload" />
        <span>{t("Upload Photo")}</span>
      </button>
    </div>
  );
}
