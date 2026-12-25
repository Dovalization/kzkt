/**
 * The one way the app says when something last changed: words for the last week, then the date.
 * Days are calendar days in the reader's time zone. A time of day is only in the note.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const DAYS_SAID_IN_WORDS = 7;

const toDayStartMs = (timeMs: number): number => new Date(timeMs).setHours(0, 0, 0, 0);

/** Rounded, because a day with a clock change is not 24 hours long. */
const countCalendarDays = (fromMs: number, toMs: number): number =>
  Math.round((toDayStartMs(toMs) - toDayStartMs(fromMs)) / DAY_MS);

const formatDay = (timeMs: number, nowMs: number, month: "short" | "long"): string => {
  const isThisYear = new Date(timeMs).getFullYear() === new Date(nowMs).getFullYear();
  const dateFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month,
    ...(isThisYear ? {} : { year: "numeric" }),
  });
  return dateFormat.format(timeMs);
};

/** "Just now", "5 min ago", "3 hours ago", "Yesterday", "4 days ago", then "12 Dec". */
export const formatChangedAt = (changedAtMs: number, nowMs: number): string => {
  const elapsedMs = Math.max(0, nowMs - changedAtMs);
  if (elapsedMs < MINUTE_MS) return "Just now";
  if (elapsedMs < HOUR_MS) return `${String(Math.floor(elapsedMs / MINUTE_MS))} min ago`;

  const dayCount = countCalendarDays(changedAtMs, nowMs);
  if (dayCount <= 0) {
    const hourCount = Math.floor(elapsedMs / HOUR_MS);
    return hourCount === 1 ? "1 hour ago" : `${String(hourCount)} hours ago`;
  }
  if (dayCount === 1) return "Yesterday";
  if (dayCount < DAYS_SAID_IN_WORDS) return `${String(dayCount)} days ago`;

  return formatDay(changedAtMs, nowMs, "short");
};

const TIME_FORMAT = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The note on a date: "Last changed 20 December, 16:05". */
export const describeChangedAt = (changedAtMs: number, nowMs: number): string =>
  `Last changed ${formatDay(changedAtMs, nowMs, "long")}, ${TIME_FORMAT.format(changedAtMs)}`;
