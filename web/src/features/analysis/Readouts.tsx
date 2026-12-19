"use client";

import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { Icon } from "@/components/icons/Icon";
import { useRedrawOnResize } from "@/components/useRedrawOnResize";
import { ToolHelpButton } from "@/features/toolhelp/ToolHelp";
import { drawHistogram } from "@/lib/analysis/drawHistogram";
import { rgbToLab } from "@/lib/color";
import type { HistogramBin } from "@/lib/analysis/histogram";
import { gamutClusters, tonalKeyNote } from "@/lib/deconstruct";
import { t } from "@/lib/i18n/core";
import { histogramSummary, paletteRelationship } from "@/lib/interpret";
import { showToast } from "@/state/ui";
import { ReadingText } from "./AdvancedTools";
import { useAnalysis } from "./session";

function copyHex(hex: string): void {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(hex).then(() => showToast(t("Copied {hex}", { hex }))).catch(() => showToast(hex));
  } else {
    showToast(hex);
  }
}

/** The handful of colors that fill most of the photo, sized by share, and the scheme they make. */
export function MainColors() {
  const frameId = useAnalysis((s) => s.frame!.id);
  const palette = useAnalysis((s) => s.frame!.palette);
  // Laid out by value, darkest to lightest, so the bar reads like a tonal scale.
  const clusters = gamutClusters(palette)
    .map((c, i) => ({ ...c, value: rgbToLab(palette[i].r, palette[i].g, palette[i].b).l }))
    .sort((a, b) => a.value - b.value);
  const relation = palette.length ? paletteRelationship(palette) : null;

  return (
    <>
      <div className="help-head">
        <h4 className="subsection-title">{t("Main Colors")}</h4>
        <ToolHelpButton tool="gamut" label={t("About Main Colors")} />
      </div>
      <div className="gamut-bar">
        {clusters.map((c, i) => (
          <button
            key={i}
            type="button"
            className="gamut-bar-swatch"
            style={{ background: c.hex, width: `${(c.share * 100).toFixed(2)}%` }}
            title={t("{hex}, {pct}%. Click to copy.", { hex: c.hex, pct: Math.round(c.share * 100) })}
            data-track="analysis.copy-color"
            onClick={() => copyHex(c.hex)}
          >
            <span className="gamut-bar-hex">{c.hex}</span>
          </button>
        ))}
      </div>
      {relation && (
        <details key={frameId} className="harmony-note">
          <summary className="collapse-summary harmony-row" data-track="analysis.note:harmony">
            <Icon name="compare" />
            <div>
              <span className="label-caps">{t("Color Harmony")}</span>
              <strong>{relation.label}</strong>
            </div>
            <svg className="collapse-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>
          <p className="hint"><ReadingText reading={relation} /></p>
        </details>
      )}
    </>
  );
}

/** A histogram canvas that redraws itself when its width changes. */
function HistogramCanvas({ bins, canvasRef }: { bins: HistogramBin[]; canvasRef: RefObject<HTMLCanvasElement | null> }) {
  const draw = useCallback(() => {
    if (canvasRef.current) drawHistogram(canvasRef.current, bins, histogramSummary(bins));
  }, [canvasRef, bins]);
  useLayoutEffect(draw, [draw]);
  useRedrawOnResize(canvasRef, draw);
  return <canvas ref={canvasRef} className="histogram-canvas" />;
}

/**
 * The brightness chart (with the reference's beside it when comparing), and
 * the tonal key it adds up to.
 */
export function Brightness() {
  const frameId = useAnalysis((s) => s.frame!.id);
  const bins = useAnalysis((s) => s.frame!.hist.bins);
  const compareBins = useAnalysis((s) => s.compare?.hist.bins);
  const histogramRef = useRef<HTMLCanvasElement>(null);
  const compareRef = useRef<HTMLCanvasElement>(null);
  const summary = histogramSummary(bins);
  const note = tonalKeyNote(bins, summary);

  return (
    <>
      <div className="help-head">
        <h4 className="subsection-title">{t("Brightness Chart")}</h4>
        <ToolHelpButton tool="histogram" label={t("About Brightness Chart")} />
      </div>
      <div className="hist-grid">
        <div>
          <p className="compare-label">{t("Yours")}</p>
          <HistogramCanvas bins={bins} canvasRef={histogramRef} />
          <p className="hint">{summary.caption}</p>
        </div>
        {compareBins && (
          <div>
            <p className="compare-label">{t("Reference")}</p>
            <HistogramCanvas bins={compareBins} canvasRef={compareRef} />
            <p className="hint">{histogramSummary(compareBins).caption}</p>
          </div>
        )}
      </div>

      {/* Keyed by photo, so a new photo starts with the note folded. */}
      <details key={frameId} className="diag-note">
        <summary className="collapse-summary diag-note-summary" data-track="analysis.note:tones">
          <Icon name="contrast" className="diag-note-icon" />
          <div className="diag-note-head">
            <strong>{note.title}</strong>
            <span className="diag-note-tag">{note.tag}</span>
          </div>
          <svg className="collapse-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <p>{note.text}</p>
      </details>
    </>
  );
}
