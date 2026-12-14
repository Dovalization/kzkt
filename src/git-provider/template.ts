import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";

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
