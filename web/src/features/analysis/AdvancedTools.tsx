"use client";

import { useCallback, useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Trans } from "@/components/Trans";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { useRedrawOnResize } from "@/components/useRedrawOnResize";
import { ToolHelpButton } from "@/features/toolhelp/ToolHelp";
import { t } from "@/lib/i18n/core";
import {
  chromaticitySummary, paradeSummary, vectorscopeSummary, waveformSummary, type Reading,
} from "@/lib/interpret";
import type { ScopeStats, Scopes } from "@/lib/scopes/compute";
import { drawChromaticity, drawParade, drawVectorscope, drawWaveform } from "@/lib/scopes/draw";
import { drawToneCurve } from "@/lib/tonecurve/draw";
import { toneCurve, useAnalysis, type ScopeKey } from "./session";

export const TONE_CURVE_FILTER_ID = "toneCurveFilter";

/** "<strong>Label.</strong> Caption." */
export function ReadingText({ reading }: { reading: Reading }) {
  return <Trans k="<strong>{label}.</strong> {caption}" values={{ label: reading.label, caption: reading.caption }} />;
}

interface ScopeInfo {
  key: Exclude<ScopeKey, "tonecurve">;
  help: () => string;
  /** Vectorscope and CIE are round plots, drawn square; the rest fill the width. */
  square: boolean;
  draw: (canvas: HTMLCanvasElement, scopes: Scopes) => void;
  read: (stats: ScopeStats) => Reading;
}

const SCOPES: ScopeInfo[] = [
  { key: "waveform", help: () => t("About Waveform"), square: false, draw: drawWaveform, read: waveformSummary },
  { key: "parade", help: () => t("About RGB Parade"), square: false, draw: drawParade, read: paradeSummary },
  { key: "vectorscope", help: () => t("About Vectorscope"), square: true, draw: drawVectorscope, read: vectorscopeSummary },
  { key: "cie", help: () => t("About CIE Chromaticity"), square: true, draw: drawChromaticity, read: chromaticitySummary },
];

/** The strip's five tools: short label and icon, and the full name over the view. */
const TOOLS: { view: ScopeKey; icon: SymbolName; label: () => string; title: () => string }[] = [
  { view: "tonecurve", icon: "show-chart", label: () => t("Tone"), title: () => t("Tone Curve") },
  { view: "waveform", icon: "graphic-eq", label: () => t("Wave"), title: () => t("Waveform") },
  { view: "parade", icon: "bar-chart", label: () => t("Parade"), title: () => t("RGB Parade") },
  { view: "vectorscope", icon: "track-changes", label: () => t("Vector"), title: () => t("Vectorscope") },
  { view: "cie", icon: "change-history", label: () => t("CIE"), title: () => t("CIE 1931") },
];

/**
 * Advanced: the five tools as an icon strip, then the open one's view: its
 * name (with Measured / Adjust on the tone curve), the plot, and its reading.
 * Nothing is drawn until its tool is open, since a hidden canvas has no size
 * to draw at.
 */
export function AdvancedTools() {
  const scopes = useAnalysis((s) => s.frame!.scopes);
  const view = useAnalysis((s) => s.scopeView);
  const open = useAnalysis((s) => s.readoutTab === "advanced");
  const tool = TOOLS.find((x) => x.view === view) ?? TOOLS[0];

  return (
    <>
      <div className="ds-tools" role="tablist" aria-label={t("Advanced Tools")}>
        {TOOLS.map((x) => (
          <button
            key={x.view}
            type="button"
            role="tab"
            id={`scope-tab-${x.view}`}
            aria-selected={view === x.view}
            aria-controls="scope-panel"
            className={`ds-tool${view === x.view ? " active" : ""}`}
            data-track={`analysis.scope:${x.view}`}
            onClick={() => useAnalysis.setState({ scopeView: x.view })}
          >
            <MsIcon name={x.icon} className={`ds-tool-icon${view === x.view ? " c-secondary" : ""}`} />
            <span>{x.label()}</span>
          </button>
        ))}
      </div>
      <div id="scope-panel" role="tabpanel" aria-labelledby={`scope-tab-${view}`} className="ds-pad ds-gap-sm">
        <header className="ds-row ds-row-sm ds-scope-head">
          <h2 className="ds-heading t-label-sm t-caps c-variant">{tool.title()}</h2>
          {view === "tonecurve" && <CurveModes />}
        </header>
        <ToneCurveCell shown={open && view === "tonecurve"} />
        {SCOPES.map((scope) => (
          <ScopeCell key={scope.key} scope={scope} scopes={scopes} shown={open && view === scope.key} />
        ))}
      </div>
    </>
  );
}

/** Measured or Adjust, as the design's two-way switch; Reset beside it while adjusting. */
function CurveModes() {
  useAnalysis((s) => s.curveVersion);
  const adjusting = toneCurve.mode === "adjust";
  return (
    <span className="ds-inline-sm">
      {adjusting && (
        <button
          type="button"
          className="ds-btn ds-btn-ghost ds-btn-icon ds-btn-sm"
          aria-label={t("Reset curve")}
          title={t("Reset curve")}
          disabled={toneCurve.isIdentity()}
          data-track="analysis.tone-curve:reset"
          onClick={() => toneCurve.reset()}
        >
          <MsIcon name="restart-alt" />
        </button>
      )}
      <span className="ds-segmented" role="group" aria-label={t("Tone Curve")}>
        <button type="button" className={adjusting ? "" : "active"} aria-pressed={!adjusting} data-track="analysis.tone-curve:measured" onClick={() => toneCurve.setMode("measured")}>
          {t("Measured")}
        </button>
        <button type="button" className={adjusting ? "active" : ""} aria-pressed={adjusting} data-track="analysis.tone-curve:adjust" onClick={() => toneCurve.setMode("adjust")}>
          {t("Adjust")}
        </button>
      </span>
    </span>
  );
}

function ScopeCell({ scope, scopes, shown }: { scope: ScopeInfo; scopes: Scopes; shown: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const draw = useCallback(() => {
    const canvas = ref.current;
    if (shown && canvas?.clientWidth) scope.draw(canvas, scopes);
  }, [scope, scopes, shown]);
  useLayoutEffect(draw, [draw]);
  useRedrawOnResize(ref, draw);

  return (
    <figure className={`ds-scope${shown ? "" : " hidden"}`} data-scope={scope.key}>
      <div className={`ds-scope-well${scope.square ? " ds-scope-well-square" : ""}`}>
        <canvas ref={ref} className="scope-canvas ds-scope-canvas" />
      </div>
      <p className="ds-text ds-reading t-body-sm c-variant">{shown && <ReadingText reading={scope.read(scopes.stats)} />}</p>
      <ToolHelpButton tool={scope.key} label={scope.help()} redesign />
    </figure>
  );
}

/**
 * Measured shows how the photo's tones are spread; Adjust bends the curve and
 * previews it live on the photo through an SVG filter, so a drag never
 * re-reads the image.
 */
function ToneCurveCell({ shown }: { shown: boolean }) {
  const version = useAnalysis((s) => s.curveVersion);
  const ref = useRef<HTMLCanvasElement>(null);

  const draw = useCallback(() => {
    const canvas = ref.current;
    if (shown && canvas?.clientWidth) drawToneCurve(canvas, toneCurve, { wide: true });
  }, [shown]);
  useLayoutEffect(draw, [draw, version]);
  useRedrawOnResize(ref, draw);

  const at = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top] as const;
  };
  const end = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    toneCurve.pointerEnd();
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <figure className={`ds-scope${shown ? "" : " hidden"}`} data-scope="tonecurve">
      <div className="ds-scope-well">
        <canvas
          ref={ref}
          className="scope-canvas curve-canvas ds-scope-canvas"
          onPointerDown={(e) => {
            if (!toneCurve.pointerDown(...at(e))) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => { if (toneCurve.pointerMove(...at(e))) e.preventDefault(); }}
          onPointerUp={end}
          onPointerCancel={end}
          onDoubleClick={(e) => toneCurve.removeAt(...at(e))}
        />
        <div className="ds-scope-ends t-body-sm c-variant"><span>{t("shadows")}</span><span>{t("highlights")}</span></div>
      </div>
      <p className="ds-text ds-reading t-body-sm c-variant">{shown && <ReadingText reading={toneCurve.summary()} />}</p>
      <ToolHelpButton tool="tonecurve" label={t("About Tone Curve")} redesign />
    </figure>
  );
}

/**
 * The tone curve as a GPU lookup the photo's canvas is filtered through, so a
 * drag stays smooth on a phone where re-processing pixels would not.
 */
export function ToneCurveFilter() {
  useAnalysis((s) => s.curveVersion);
  const table = toneCurve.tableValues();
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <filter id={TONE_CURVE_FILTER_ID} colorInterpolationFilters="sRGB">
        <feComponentTransfer>
          <feFuncR type="table" tableValues={table} />
          <feFuncG type="table" tableValues={table} />
          <feFuncB type="table" tableValues={table} />
        </feComponentTransfer>
      </filter>
    </svg>
  );
}
