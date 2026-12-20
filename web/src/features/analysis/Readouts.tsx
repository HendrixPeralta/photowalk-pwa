"use client";

import { useCallback, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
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

/**
 * A row that opens to explain itself, as the design's Color Harmony row: an
 * amber icon, a small caps label over the value in amber, and a chevron.
 * Keyed by photo where it's used, so a new photo starts folded.
 */
function ExplainRow({ icon, label, value, className, track, children }: {
  icon: SymbolName;
  label: string;
  value: string;
  className?: string;
  /** Usage name noted when the explanation is opened. */
  track?: string;
  children: ReactNode;
}) {
  return (
    <details className={`ds-explain ${className ?? ""}`}>
      <summary className="ds-explain-row" data-track={track}>
        <span className="ds-inline-sm">
          <MsIcon name={icon} className="c-secondary" />
          <span className="ds-col ds-gap-0">
            <span className="t-label-sm t-caps c-variant">{label}</span>
            <strong className="t-title-md c-secondary">{value}</strong>
          </span>
        </span>
        <MsIcon name="expand-more" className="c-variant ds-explain-chevron" />
      </summary>
      <p className="ds-text ds-reading t-body-sm c-variant">{children}</p>
    </details>
  );
}

/** Main Colors: the handful of colors that fill most of the photo, darkest to lightest, and the scheme they make. */
export function MainColors() {
  const frameId = useAnalysis((s) => s.frame!.id);
  const palette = useAnalysis((s) => s.frame!.palette);
  // Laid out by value, darkest to lightest, so the row reads like a tonal scale.
  const clusters = gamutClusters(palette)
    .map((c, i) => ({ ...c, value: rgbToLab(palette[i].r, palette[i].g, palette[i].b).l }))
    .sort((a, b) => a.value - b.value);
  const relation = palette.length ? paletteRelationship(palette) : null;

  return (
    <>
      <div className="ds-pad">
        <header className="ds-row ds-row-sm">
          <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Main Colors")}</h2>
          <ToolHelpButton tool="gamut" label={t("About Main Colors")} redesign />
        </header>
        <div className="ds-swatches" style={{ gridTemplateColumns: `repeat(${clusters.length || 1}, minmax(0, 1fr))` }}>
          {clusters.map((c, i) => (
            <button
              key={i}
              type="button"
              className="gamut-bar-swatch ds-swatch"
              style={{ background: c.hex }}
              title={t("{hex}, {pct}%. Click to copy.", { hex: c.hex, pct: Math.round(c.share * 100) })}
              data-track="analysis.copy-color"
              onClick={() => copyHex(c.hex)}
            >
              <span className="ds-swatch-hex">{c.hex}</span>
            </button>
          ))}
        </div>
      </div>
      {relation && (
        <ExplainRow key={frameId} icon="palette" label={t("Color Harmony")} value={relation.label} className="ds-harmony" track="analysis.note:harmony">
          <ReadingText reading={relation} />
        </ExplainRow>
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
  return <canvas ref={canvasRef} className="histogram-canvas ds-scope-canvas" />;
}

/**
 * Light: the brightness chart (with the reference's beside it when
 * comparing), its reading, and the tonal key it adds up to.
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
      <div className="ds-pad">
        <header className="ds-row ds-row-sm">
          <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Brightness Chart")}</h2>
          <ToolHelpButton tool="histogram" label={t("About Brightness Chart")} redesign />
        </header>
        <div className={compareBins ? "ds-pair" : undefined}>
          <div className="ds-col ds-gap-sm">
            {compareBins && <span className="t-label-sm t-caps c-variant">{t("Yours")}</span>}
            <div className="ds-scope-well">
              <HistogramCanvas bins={bins} canvasRef={histogramRef} />
            </div>
            <p className="ds-text t-body-sm c-variant">{summary.caption}</p>
          </div>
          {compareBins && (
            <div className="ds-col ds-gap-sm">
              <span className="t-label-sm t-caps c-variant">{t("Reference")}</span>
              <div className="ds-scope-well">
                <HistogramCanvas bins={compareBins} canvasRef={compareRef} />
              </div>
              <p className="ds-text t-body-sm c-variant">{histogramSummary(compareBins).caption}</p>
            </div>
          )}
        </div>
      </div>

      <ExplainRow key={frameId} icon="contrast" label={note.tag} value={note.title} className="ds-tonal" track="analysis.note:tones">
        {note.text}
      </ExplainRow>
    </>
  );
}
