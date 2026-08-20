import { FormatError } from "./errors";

/**
 * The two refusals that are about VALUES rather than shape, and so cannot be
 * expressed as a Zod schema.
 *
 * Both run on the way out and on the way in, which is what stops them being
 * advice: a design that cannot be written is a design that never reaches a
 * repository, and a file that cannot be read is one whose problem is named
 * rather than absorbed. Neither imports the document types — they take plain
 * structures, so `document.ts` and `text.ts` can both reach them without a
 * cycle.
 */

/**
 * Non-finite numbers, refused with the path that held one.
 *
 * A walk rather than a check at each of the thirty positions a number can
 * occupy, because `params` is an open record and no per-field check would ever
 * reach it. `canonicalDesignForm` refuses the same values for the same reason —
 * a form that silently differs is worse than one that refuses.
 *
 * The parser runs it BEFORE Zod: YAML spells `.inf` and `.nan`, so a file can
 * carry one, and Zod's own refusal reports "expected number, received number" —
 * a true sentence that tells a reader nothing. One walk in both directions is
 * also what makes `docs/FORMAT.md` §4.5's "at parse and at write" one mechanism
 * rather than two that can disagree.
 */
export const refuseNonFiniteNumbers = (value: unknown, file: string, path = ""): void => {
  if (typeof value === "number") {
    if (Number.isFinite(value)) return;
    throw new FormatError(file, path, `${String(value)} is not a finite number`);
  }

  if (Array.isArray(value)) {
    value.forEach((each, index) => refuseNonFiniteNumbers(each, file, `${path}[${index}]`));
    return;
  }

  if (value !== null && typeof value === "object") {
    Object.entries(value).forEach(([key, each]) =>
      refuseNonFiniteNumbers(each, file, path === "" ? key : `${path}.${key}`),
    );
  }
};

/**
 * Words that are never innocent as part of a longer name.
 *
 * `docs/FORMAT.md` §4.8. Deliberately a check on KEYS and not a scan of values:
 * a value scanner is a heuristic that both misses things and cries wolf, and
 * shipping one would imply a guarantee this format cannot make. The honest
 * claim is *there is nowhere here that a secret belongs*, and this enforces
 * exactly that claim and no more.
 */
const NEVER_INNOCENT = [
  "password",
  "passwd",
  "passphrase",
  "secret",
  "credential",
  "apikey",
  "apitoken",
  "accesskey",
  "accesstoken",
  "privatekey",
  "authtoken",
  "refreshtoken",
  "bearertoken",
  "sessiontoken",
];

/**
 * Words that are suspicious ALONE and ordinary as a part.
 *
 * The two tiers exist because one list cannot do both jobs, and the corpus
 * proves it: `cache.redis` declares `keySkew`, and a rate limiter would declare
 * something like `tokenBucketSize` — both refused outright by a substring match
 * on `key` or `token`, and both entirely innocent. A refusal here blocks a save,
 * so a false positive is not a warning anyone can dismiss; it is a design that
 * cannot be stored.
 */
const SUSPICIOUS_ALONE = new Set(["key", "token", "auth", "authorization"]);

/** Case and separators carry no meaning here — `api_key`, `apiKey`, `API-KEY`. */
const normalise = (key: string): string => key.toLowerCase().replace(/[-_.]/g, "");

export const isSecretShaped = (key: string): boolean => {
  const normalised = normalise(key);
  return (
    SUSPICIOUS_ALONE.has(normalised) || NEVER_INNOCENT.some((word) => normalised.includes(word))
  );
};

/** Structural, so this file needs no document type and no cycle comes with it. */
interface NodeWithParams {
  params?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * `nodes[].params` and nowhere else, because that is the only open key space in
 * the format — everywhere else the keys are ours and none of them is a
 * credential. Text params never reach the solver (invariant 10), so no field
 * here has a secret as its PURPOSE either.
 */
export const refuseSecretKeys = (
  nodes: Readonly<Record<string, NodeWithParams>>,
  file: string,
): void => {
  Object.entries(nodes).forEach(([nodeId, node]) => {
    Object.keys(node.params ?? {}).forEach((key) => {
      if (!isSecretShaped(key)) return;
      throw new FormatError(
        file,
        `nodes.${nodeId}.params.${key}`,
        `\`${key}\` names a secret, and these files live in repositories that may be public`,
      );
    });
  });
};
