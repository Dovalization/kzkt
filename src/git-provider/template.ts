import { PROJECT_URL } from "@/shared/lib/project";

/** A sensible name, which the person is free to change on GitHub's own form. */
export const SUGGESTED_REPOSITORY_NAME = "kzkt-designs";

/**
 * The gate a new designs repository copies in. The app does not write it into the
 * repository: a workflow file needs the GitHub App's permission for workflows.
 */
export const TEMPLATE_WORKFLOW_URL = `${PROJECT_URL}/blob/main/designs-template/.github/workflows/kzkt.yml`;

export const TEMPLATE_FOLDER_URL = `${PROJECT_URL}/tree/main/designs-template`;

/**
 * GitHub's plain form for a new repository. Built from the connection's host, so a
 * self-hosted Enterprise Server gets its own `/new`.
 */
export const buildNewRepositoryUrl = (host: string): string => {
  const parameters = new URLSearchParams({
    name: SUGGESTED_REPOSITORY_NAME,
    description: "System designs, as files. Checked by kzkt in CI.",
    visibility: "private",
  });

  return `https://${host}/new?${parameters.toString()}`;
};
