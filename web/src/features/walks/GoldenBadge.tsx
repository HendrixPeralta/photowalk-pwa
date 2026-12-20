"use client";

import { useState } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import { fixIsFresh, geolocationSupported } from "@/lib/geo";
import { getDateLocale, t } from "@/lib/i18n/core";
import { lightWindow, solarTimes } from "@/lib/sun";
import { useNow } from "@/lib/useNow";
import { locate, useFix } from "@/state/geo";
import type { Fix } from "@/state/types";
import { showToast } from "@/state/ui";

export interface GoldenReading {
  text: string;
  state: "now" | "next";
  title: string;
}

const hhmm = (date: Date) =>
  date.toLocaleTimeString(getDateLocale(), { hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * One short line of golden-hour timing: minutes left inside the window,
 * otherwise the clock time the next one opens. After sunset that means
 * tomorrow morning rather than a window that already closed.
 */
export function goldenReading(now: Date, fix: Pick<Fix, "lat" | "lon">): GoldenReading {
  const light = lightWindow(now, fix.lat, fix.lon);
  const times = light.times;

  if (light.phase === "golden") {
    return { text: t("{n} min of golden hour left", { n: light.minutesTo ?? 0 }), state: "now", title: light.label };
  }
  if (light.phase === "blue" && times.sunrise) {
    return { text: t("Golden {time}", { time: hhmm(times.sunrise) }), state: "next", title: t("Morning golden hour starts at sunrise") };
  }
  if (light.phase === "day") {
    const target = times.goldenEveningStart || times.sunset;
    if (target) return { text: t("Golden {time}", { time: hhmm(target) }), state: "next", title: light.label };
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const next = solarTimes(tomorrow, fix.lat, fix.lon);
  if (next.sunrise) {
    return { text: t("Golden {time}", { time: hhmm(next.sunrise) }), state: "next", title: t("Tomorrow morning golden hour") };
  }
  return { text: light.label, state: "next", title: light.label };
}

/** The next sunset: today's, or tomorrow's once today's has passed. Null where the sun doesn't set. */
function nextSunset(now: Date, fix: Pick<Fix, "lat" | "lon">): Date | null {
  const today = solarTimes(now, fix.lat, fix.lon).sunset;
  if (today && today > now) return today;
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return solarTimes(tomorrow, fix.lat, fix.lon).sunset;
}

/**
 * The top section of Walks: sunset. Worked out on the device from the clock
 * and a cached coarse position. With no position it says so, and Add
 * location asks for one, rather than quoting a sunset for a city the user
 * isn't in. With one, the time on the right and the golden hour under the label.
 */
export function SunsetRow() {
  const fix = useFix((s) => s.fix);
  // Minute resolution is plenty for a countdown in minutes.
  const now = useNow(30_000);
  const [status, setStatus] = useState<string | null>(null);
  const fresh = fixIsFresh(fix, now);
  const supported = geolocationSupported();

  const onClick = async () => {
    if (!supported) { showToast(t("This browser has no location support.")); return; }
    setStatus(t("Finding your location…"));
    try {
      await locate();
      setStatus(null);
    } catch (err) {
      const message = (err as Error).message;
      setStatus(message);
      showToast(message);
    }
  };

  const reading = fresh && fix ? goldenReading(new Date(now), fix) : null;
  const sunset = fresh && fix ? nextSunset(new Date(now), fix) : null;

  return (
    <section className="ds-section ds-section-tight ds-split">
      <div className="ds-col">
        <div className="ds-inline">
          <MsIcon name="wb-twilight" className="c-secondary" />
          <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Sunset")}</h2>
        </div>
        <span className="golden-sub t-body-sm c-variant" title={reading?.title}>
          {reading ? reading.text : supported ? t("Set location to view sunset time") : t("Golden-hour timings need location support.")}
        </span>
      </div>
      {fresh ? (
        <span className="cadence-golden t-headline-md t-mono c-secondary t-num" data-state={reading?.state}>
          {sunset ? hhmm(sunset) : "--:--"}
        </span>
      ) : (
        <button type="button" className="cadence-golden ds-btn ds-btn-secondary" data-state="nofix" data-track="walks.golden-hour" onClick={onClick}>
          <MsIcon name="wb-twilight" className="c-secondary" />
          <span>{status ?? (supported ? t("Add location") : t("No location support"))}</span>
        </button>
      )}
    </section>
  );
}
