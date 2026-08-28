import { ExternalLink } from "lucide-react";

import type { ComponentProps } from "react";

/**
 * A Git provider's own mark, as a path this repository owns.
 *
 * **One module, after two.** A second set of the same logos lived beside this
 * one on a different grid, with no fallback — each file's comment
 * explained why it owned paths and neither mentioned the other, so a GitHub
 * mark could be either of two drawings depending on which import a caller
 * reached for. This is the one that survives, because the fallback is the half
 * that matters: a provider with no artwork must still render.
 *
 * **Why these are hand-held rather than installed.** `lucide-react` carried
 * brand icons until v1 and dropped them; the packs that still have them ship
 * three thousand glyphs for the two used here, which is a dependency taken on
 * for two paths. `render/type-icons.ts` already owns lucide paths for the
 * canvas, so owning a path is a shape this codebase has.
 *
 * **The cost, stated rather than discovered.** A mark is a per-provider ASSET,
 * and `git-provider/` is a port designed to take adapters — a self-hosted Gitea
 * or Forgejo has no entry here and must not be blocked on artwork. Hence the
 * fallback: an unknown provider gets `ExternalLink`, which says "this opens
 * somewhere else" without claiming to know whose logo to draw.
 *
 * **And they can go stale.** These are the marks as of 2026-08; GitLab
 * refreshed its tanuki in 2025, and a provider that redraws its logo makes this
 * file wrong in a way nothing can detect. That is the trade accepted above.
 *
 * Trademarks belong to their owners. They are used here only to link to the
 * service they name, which is the use every provider's brand guidelines permit.
 */

/**
 * Octicons' `mark-github`, on its native 16-unit grid.
 *
 * Kept at its own viewBox rather than rescaled to 24 — a hand-copied path
 * re-fitted by hand is a second thing that can be wrong.
 */
const GITHUB =
  "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.012 8.012 0 0 0 16 8c0-4.42-3.58-8-8-8z";

/** The tanuki, on a 24-unit grid. */
const GITLAB =
  "M23.6004 9.5927l-.0337-.0862L20.3.9814a.851.851 0 00-.3362-.405.8748.8748 0 00-.9997.0539.8748.8748 0 00-.29.4399l-2.2055 6.748H7.5375l-2.2057-6.748a.8573.8573 0 00-.29-.4412.8748.8748 0 00-.9997-.0537.8585.8585 0 00-.3361.4049L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 002.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 001.2197 0l1.4995-1.1321 2.4619-1.8633 5.006-3.7489.0125-.01a6.0682 6.0682 0 002.0094-7.003z";

const MARK: Record<string, { path: string; box: string }> = {
  github: { path: GITHUB, box: "0 0 16 16" },
  gitlab: { path: GITLAB, box: "0 0 24 24" },
};

interface GitProviderMarkProps extends ComponentProps<"svg"> {
  /**
   * The provider's id, as `RemoteHome.gitProvider` spells it.
   *
   * A plain string rather than the `GitProvider` enum, because the fallback is
   * the point: this has to render for a provider the enum does not yet name.
   */
  gitProvider: string;
}

export function GitProviderMark({ gitProvider, ...props }: GitProviderMarkProps) {
  const mark = MARK[gitProvider];
  if (mark === undefined) return <ExternalLink {...props} />;

  return (
    <svg viewBox={mark.box} fill="currentColor" aria-hidden {...props}>
      <path d={mark.path} />
    </svg>
  );
}
