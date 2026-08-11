/**
 * The one or two letters an avatar falls back to when there is no picture.
 *
 * "Guilherme Doval" is GD, a single-word name is its first letter, and an
 * email is the first letter of its local part. `"?"` when there is neither —
 * an empty avatar reads as broken, where a placeholder reads as unknown.
 *
 * In `shared/lib` rather than duplicated at the second call site, which is
 * where the Rule of Three would normally leave it. This is the identical
 * function for the identical purpose in both places rather than two things
 * that happen to look alike, and "how this app renders a person" is exactly
 * the app vocabulary this folder holds.
 */
export function initialsFrom(name: string | null, email: string | null): string {
  const source = name?.trim() ?? email?.split("@")[0] ?? "";
  const words = source.split(/[\s._-]+/).filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word[0] ?? "");
  return initials.join("").toUpperCase() || "?";
}
