// The shape of usage events, shared by the app that queues them and the
// server that checks them.

export interface UsageEvent {
  name: string;
  detail?: string;
  /** Milliseconds since the epoch, on the phone's clock. */
  at: number;
}

export const USAGE_LIMITS = {
  /** Events in one request. The app sends in batches of at most this. */
  batch: 100,
  /** How far back an event may be dated: older ones are dropped. */
  maxAgeMs: 30 * 24 * 60 * 60 * 1000,
  /** How far ahead of the server's clock a phone may be. */
  maxSkewMs: 10 * 60 * 1000,
  detail: 80,
} as const;

/** Lowercase words joined by dots, dashes or underscores: "analysis.overlay". */
export const USAGE_NAME = /^[a-z0-9][a-z0-9._-]{0,59}$/;
