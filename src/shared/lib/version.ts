const SHORT_SHA_LENGTH = 7;

/** The first seven characters of a commit sha, or nothing when the build has no commit. */
export const formatShortSha = (commitSha: string | undefined): string | undefined =>
  commitSha?.slice(0, SHORT_SHA_LENGTH);

/** The `<meta name="version">` of a page, which a deployment without a commit does not have. */
export const buildVersionMetadata = (
  commitSha: string | undefined,
): { other?: { version: string } } => {
  const version = formatShortSha(commitSha);
  return version === undefined ? {} : { other: { version } };
};

/** The version that `buildVersionMetadata` put in the page that is open. */
export const readPageVersion = (): string | undefined =>
  document.querySelector<HTMLMetaElement>('meta[name="version"]')?.content;
