const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * When a design last changed, said the way a list is scanned: words for the last two days, then
 * the date.
 */
export const formatEditedAt = (editedAtMs: number, nowMs: number): string => {
  const elapsedMs = Math.max(0, nowMs - editedAtMs);
  if (elapsedMs < MINUTE_MS) return "just now";
  if (elapsedMs < HOUR_MS) return `${String(Math.floor(elapsedMs / MINUTE_MS))} min ago`;

  const hourCount = Math.floor(elapsedMs / HOUR_MS);
  if (hourCount === 1) return "1 hour ago";
  if (elapsedMs < DAY_MS) return `${String(hourCount)} hours ago`;
  if (elapsedMs < 2 * DAY_MS) return "yesterday";

  const editedAt = new Date(editedAtMs);
  const isThisYear = editedAt.getFullYear() === new Date(nowMs).getFullYear();
  const dateFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(isThisYear ? {} : { year: "numeric" }),
  });
  return dateFormat.format(editedAt);
};
