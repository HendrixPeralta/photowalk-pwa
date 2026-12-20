"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { t } from "@/lib/i18n/core";
import { AdvancedTools, ToneCurveFilter } from "./AdvancedTools";
import { ANALYSIS_FILE_INPUT_ID } from "./AnalysisDock";
import { PhotoPanes } from "./PhotoPanes";
import { Brightness, MainColors } from "./Readouts";
import { analyzeFile, loadDefaultPhoto, useAnalysis, type ReadoutTab } from "./session";

/**
 * Photo Breakdown: the photo with its guide and exposure, then Color, Light
 * and Advanced, one column split by hairlines. Summary and Upload Photo dock
 * above the tabs (AnalysisDock).
 */
export function AnalysisScreen() {
  const hasPhoto = useAnalysis((s) => Boolean(s.frame));
  const comparing = useAnalysis((s) => Boolean(s.compare));
  const inputRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);

  // A first visit opens the bundled sample, so every tool has something to read.
  useEffect(() => {
    void loadDefaultPhoto();
  }, []);

  const input = (
    <input
      ref={inputRef}
      id={ANALYSIS_FILE_INPUT_ID}
      type="file"
      accept="image/*"
      className="visually-hidden"
      aria-hidden="true"
      tabIndex={-1}
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void analyzeFile(file);
      }}
    />
  );

  if (!hasPhoto) {
    return (
      <section className="view" data-view="analyze">
        <ToneCurveFilter />
        {input}
        {/* The same big start square as Live Walk before a walk. */}
        <button type="button" className="live-start live-start-note" data-track="analysis.choose-photo" onClick={() => inputRef.current?.click()}>
          {t("Choose Photo")}
          <small>{t("Pick a photo to check its composition, main colors and brightness, with more detailed tools if you want to dig deeper.")}</small>
        </button>
      </section>
    );
  }

  return (
    <section className={`view ds-main${comparing ? " comparing" : ""}`} data-view="analyze">
      <ToneCurveFilter />
      {input}
      <PhotoPanes imageRef={imageRef} overlayRef={overlayRef} />
      <ReadoutTabs />
    </section>
  );
}

const TABS: { tab: ReadoutTab; label: () => string }[] = [
  { tab: "color", label: () => t("Color") },
  { tab: "light", label: () => t("Light") },
  { tab: "advanced", label: () => t("Advanced") },
];

/** Color, Light and Advanced, one at a time, under a three-way tab bar. */
function ReadoutTabs() {
  const active = useAnalysis((s) => s.readoutTab);
  const panels: Record<ReadoutTab, ReactNode> = {
    color: <MainColors />,
    light: <Brightness />,
    advanced: <AdvancedTools />,
  };

  return (
    <section className="ds-readouts">
      <div className="ds-tabs" role="tablist" aria-label={t("Photo readouts")}>
        {TABS.map(({ tab, label }) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`readout-tab-${tab}`}
            aria-selected={active === tab}
            aria-controls={`readout-panel-${tab}`}
            className={`ds-tab t-label-lg${active === tab ? " active" : ""}`}
            data-track={`analysis.readout:${tab}`}
            onClick={() => useAnalysis.setState({ readoutTab: tab })}
          >
            {label()}
          </button>
        ))}
      </div>
      {TABS.map(({ tab }) => (
        <div
          key={tab}
          role="tabpanel"
          id={`readout-panel-${tab}`}
          aria-labelledby={`readout-tab-${tab}`}
          className="ds-readout-panel"
          hidden={active !== tab}
        >
          {panels[tab]}
        </div>
      ))}
    </section>
  );
}
