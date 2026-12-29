export const POLL_DURATION_OPTIONS: ReadonlyArray<readonly [number, string]> = [
  [300, '5 minutes'],
  [1800, '30 minutes'],
  [3600, '1 hour'],
  [21600, '6 hours'],
  [86400, '1 day'],
  [259200, '3 days'],
  [604800, '7 days'],
  [2419200, '28 days'],
];

export const DEFAULT_POLL_EXPIRES_IN = 86400;

export function getSupportedPollDurations(
  minExpiration: number,
  maxExpiration: number,
): ReadonlyArray<readonly [number, string]> {
  const filtered = POLL_DURATION_OPTIONS.filter(
    ([sec]) => sec >= minExpiration && sec <= maxExpiration,
  );
  return filtered.length > 0 ? filtered : POLL_DURATION_OPTIONS;
}

export function clampPollDuration(
  seconds: number,
  minExpiration: number,
  maxExpiration: number,
): number {
  const supported = getSupportedPollDurations(minExpiration, maxExpiration);
  const first = supported[0][0];
  const last = supported[supported.length - 1][0];
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return clampPollDuration(DEFAULT_POLL_EXPIRES_IN, minExpiration, maxExpiration);
  }
  const clamped = Math.min(Math.max(seconds, first), last);
  let best = first;
  let bestDiff = Math.abs(clamped - first);
  for (const [sec] of supported) {
    const diff = Math.abs(clamped - sec);
    if (diff < bestDiff) {
      best = sec;
      bestDiff = diff;
    }
  }
  return best;
}

export function derivePollExpiresIn(
  expiresAt: string | null | undefined,
  createdAt: string | null | undefined,
  minExpiration: number,
  maxExpiration: number,
): number {
  if (!expiresAt || !createdAt) {
    return clampPollDuration(DEFAULT_POLL_EXPIRES_IN, minExpiration, maxExpiration);
  }
  const expMs = Date.parse(expiresAt);
  const createdMs = Date.parse(createdAt);
  if (Number.isNaN(expMs) || Number.isNaN(createdMs) || expMs <= createdMs) {
    return clampPollDuration(DEFAULT_POLL_EXPIRES_IN, minExpiration, maxExpiration);
  }
  const durationSeconds = Math.round((expMs - createdMs) / 1000);
  return clampPollDuration(durationSeconds, minExpiration, maxExpiration);
}
