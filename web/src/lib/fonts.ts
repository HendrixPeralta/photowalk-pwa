import { Instrument_Sans, Roboto_Mono, Work_Sans } from "next/font/google";

// Self-hosted by next/font. The CSS variables feed the --font-* tokens in
// globals.css. Canvas code (the export sheets) must read the generated family
// names from here, because next/font renames each family with a hash.

/** Headings, labels and buttons. */
export const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-instrument-sans",
  display: "swap",
});

/** Running text. */
export const workSans = Work_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-work-sans",
  display: "swap",
});

/** Clocks, codes and every other readout. */
export const robotoMono = Roboto_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-roboto-mono",
  display: "swap",
});

export const fontVariables = [instrumentSans.variable, workSans.variable, robotoMono.variable].join(" ");
