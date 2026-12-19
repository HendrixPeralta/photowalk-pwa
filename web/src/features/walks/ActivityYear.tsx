"use client";

import { Trans } from "@/components/Trans";
import { buildWeeks, heatmapSummary, heatmapTotals, levelFor, monthName } from "@/lib/heatmap";
import { getDateLocale, t } from "@/lib/i18n/core";
import { totalActivityHours } from "@/lib/stats";
import { useNow } from "@/lib/useNow";
import { formatHours, localDateKey } from "@/lib/util";
import { useAppStore } from "@/state/appStore";

/** Weeks on the grid: the last 24, a column each, today in the last. */
const WEEKS_SHOWN = 24;
/** Month names over the grid, the current month last. */
const MONTHS_SHOWN = 7;

/** Shooting activity: lifetime totals, the last 24 weeks as a heatmap, the year in a line, and the key. */
export function ActivityYear() {
  const activityLog = useAppStore((s) => s.activityLog);
  const walks = useAppStore((s) => s.profile.walksCompleted);
  const now = useNow(60_000);

  const { weeks, today } = buildWeeks(new Date(now));
  // The summary line covers the whole year, as its words say; the grid shows the recent part.
  const { totalHours, activeDays } = heatmapTotals(activityLog, weeks, today);
  const shown = weeks.slice(-WEEKS_SHOWN);
  const thisMonth = new Date(now).getMonth();
  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => monthName((thisMonth - (MONTHS_SHOWN - 1 - i) + 12) % 12));

  return (
    <section className="ds-section cadence-year">
      <header className="ds-row ds-row-sm">
        <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Shooting activity")}</h2>
        <span className="activity-lifetime t-label-sm t-mono c-variant t-num">
          <Trans
            k="<strong>{hours}</strong> shot · <strong>{walks}</strong> walks"
            values={{ hours: formatHours(totalActivityHours(activityLog)), walks }}
          />
        </span>
      </header>

      <div className="ds-col">
        <div className="ds-heat-months t-body-sm c-variant">
          {months.map((m, i) => <span key={i}>{m}</span>)}
        </div>
        <div className="ds-heat-grid" role="img" aria-label={t("Shooting activity")}>
          {shown.flat().map((day) => {
            const key = localDateKey(day);
            if (day > today) return <span key={key} className="ds-heat-cell" data-future="" />;
            const hours = activityLog[key] || 0;
            const date = day.toLocaleDateString(getDateLocale(), { month: "short", day: "numeric" });
            const label = hours > 0
              ? t("{date}: {hours} shooting", { date, hours: formatHours(hours) })
              : t("{date}: no walk logged", { date });
            return <span key={key} className="ds-heat-cell" data-level={levelFor(hours)} title={label} />;
          })}
        </div>
      </div>

      <footer className="ds-row ds-row-sm">
        <span className="t-body-sm c-variant t-num">{heatmapSummary(activeDays, totalHours)}</span>
        <span className="ds-inline t-body-sm c-variant">
          {t("Less")}
          {[0, 1, 2, 3, 4].map((level) => <span key={level} className="ds-heat-key" data-level={level} />)}
          {t("More")}
        </span>
      </footer>
    </section>
  );
}
