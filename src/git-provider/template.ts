/**
 * The repository somebody's designs go in, before they have one.
 *
 * **KZKT does not create it through the API, and that is the decision rather
 * than a limitation.** `POST /user/repos` needs `administration: write` on the
 * App, which every installer would then see described as "repository creation,
 * deletion, settings, teams, and collaborators" — including the majority who
 * only ever connect a repository that already exists.
 *
 * A prefilled `github.com/new` costs no permission at all and gives MORE: the
 * API creates an empty repository, and a template hands back one that already
 * contains `.kzkt/` and a `kzkt check` workflow. Somebody reaching this button
 * has a design worth keeping, which is exactly where the gate starts paying
 * (ADR-017), so arriving with it wired is the outcome rather than a
 * consolation prize. Phase 31 has the full comparison.
 *
 * The two costs are real and are paid in the flow rather than hidden: after the
 * round trip this app has to ask which repository came back, and the new
 * repository is not covered by the existing installation, so the last step
 * sends them to add it.
 */

import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";

/**
 * The template this points at, which has to EXIST for any of it to work.
 *
 * It is the first artefact this project publishes that is not code, and its
 * contents are a product surface: they are what somebody's first repository
 * looks like, and what a reviewer meets in the first pull request.
 *
 * **The owner is a personal account, decided 2026-08-25.** It was `kzkt`, which
 * is not an org this project failed to create — `github.com/kzkt` is a dormant
 * account somebody else registered on 2026-01-23, and GitHub shares one
 * namespace between users and orgs, so that handle is unavailable rather than
 * merely unclaimed. The button pointed at a stranger.
 *
 * An org was weighed and declined for now. It buys nothing at one contributor,
 * and the cost of deferring is close to zero: this handle appears only in
 * GitHub's "generated from" attribution, so moving later is one line here plus
 * a repository transfer, and redirects survive it. What carries the product is
 * the command a stranger types in CI, `kzkt check`, which a release file
 * installs. Nothing goes to the npm registry, so no npm name carries it.
 *
 * The window is open while the repository is private and unreferenced, and
 * narrows once it is public. That is the thing to watch, not the calendar.
 */
export const STARTER_TEMPLATE = {
  owner: "Dovalization",
  name: "designs-starter",
} as const;

/** A sensible name, which the person is free to change on GitHub's own form. */
export const SUGGESTED_REPOSITORY_NAME = "kzkt-designs";

/**
 * Where to send somebody to create a designs repository.
 *
 * Built from the connection's host for the reason every URL here is: a
 * self-hosted Enterprise Server serves `/new` on its own domain, and a template
 * on `github.com` is not visible from it — which is why a self-hosted
 * deployment gets the plain form and no template, rather than a link that
 * fails.
 */
export const buildNewRepositoryUrl = (host: string): string => {
  const isHosted = host === DEFAULT_GIT_PROVIDER_HOST.github;
  const parameters = new URLSearchParams({
    name: SUGGESTED_REPOSITORY_NAME,
    description: "System designs, as files. Checked by kzkt in CI.",
    visibility: "private",
    ...(isHosted
      ? { template_owner: STARTER_TEMPLATE.owner, template_name: STARTER_TEMPLATE.name }
      : {}),
  });

  return `https://${host}/new?${parameters.toString()}`;
};
