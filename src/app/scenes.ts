import { buildDesignAddressSegments } from "@/git-provider/repository";

import type { Design } from "kzkt/design/design";
import type { HistoryEntry } from "kzkt/design/history";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The scenes, and where each one lives.
 *
 * A scene is a screen you are on.
 */

/**
 * A design opened from the cloud: the row's id, and the document to start from.
 *
 * The workload is absent for a design saved before it was stored, not for one
 * that has none — every solve needs a workload, so the provider supplies a
 * default rather than treating this as an empty traffic model.
 */
export type OpenDesign = OpenDesignDocument & DesignHome;

/** Where a design is kept, which also says where its edits go. */
interface DesignHome {
  repository?: RepositoryHome | undefined;
}

interface OpenDesignDocument {
  id: string;
  design: Design;
  workload?: WorkloadInput | undefined;
  /**
   * A window of the design's persisted history, and the design it starts from.
   * A window rather than the whole log because the store copies `history` on
   * every dispatch.
   */
  history?: DesignHistorySeed | undefined;
}

export interface RepositoryHome {
  /**
   * The directory this design's working copy lives in.
   *
   * Carried rather than derived, because only a design WITH a remote has an
   * address to find one from. `findCloneId` does that in the browser for
   * those; a repository with no remote was given its id when it was created.
   */
  repositoryId: string;
  /**
   * The workspace this repository's working copy lives in.
   *
   * One per signed-in person, so two accounts on one browser never share a
   * disk.
   */
  workspaceId: string;
  designPath: string;
  author: { name: string; email: string };
  /** Where it pushes, when it has somewhere. */
  remote?: RemoteHome | undefined;
}

/**
 * The remote half of a home: where it goes, and what it held when this page was
 * rendered.
 *
 * `headSha` is the parent for the next commit and moves with every write, so
 * this is a STARTING point rather than live state — the working copy carries it
 * forward from there, in its own refs.
 */
export interface RemoteHome {
  gitProvider: string;
  host: string;
  projectPath: string;
  /** The branch this design was opened at — the address's, or the default. */
  branch: string;
  /**
   * What the repository calls its default branch.
   *
   * **Carried rather than assumed to be `main`**, which is the bug this field
   * exists to close. Omitting `?branch=` means the default, and `main` was
   * hardcoded as that everywhere — true for every local repository, since
   * `initRepository` starts them there, and false for any remote whose default
   * is something else. The test repository defaults to `sale-prep-2026`: switching
   * to its `main` stripped the query, and the stripped URL reopened at
   * `sale-prep-2026`, so the address named one branch and the canvas drew
   * another. It also protected the wrong branch from deletion.
   */
  defaultBranch: string;
  /**
   * A branch the address named that the REMOTE does not have.
   *
   * **Set instead of treating the address as wrong**, because the server is not
   * in a position to say so: a branch made in this browser and never pushed
   * exists, holds a design, and is invisible to the provider. The page reads
   * the default's bytes so there is something to seed with, and hands the name
   * over — the working copy is the only thing that can tell "a local branch"
   * from "a link that outlived its branch".
   *
   * `branch` above is therefore where the SEED came from, which is not always
   * where the canvas ends up.
   */
  unresolvedBranch?: string | undefined;
  headSha: string;
  /**
   * The design file as the repository holds it, byte for byte.
   *
   * The seed for this design's working copy. It travels beside the parsed
   * design rather than being re-serialised on the client for the reason
   * `OpenedDesign.text` records: the local blob has to hash to the remote's, or
   * opening a design shows a diff nobody made.
   */
  text: string;
}

/** What `historyWindow` hands the client, flattened for the RSC boundary. */
export interface DesignHistorySeed {
  base: Design;
  basePosition: number;
  entries: HistoryEntry[];
}

export type AttemptHome = { kind: "account"; accountId: string } | { kind: "visitor" };

export type Scene =
  | { name: "menu" }
  | { name: "scenario"; scenarioId: string; attempt: AttemptHome }
  | { name: "design"; design: OpenDesign };

/**
 * The three that are a canvas. `menu` is the one that is not, and saying so in
 * the type is what stops `Workspace` being handed a screen it cannot draw.
 */
export type CanvasScene = Exclude<Scene, { name: "menu" }>;

/**
 * Percent-encode segments, and only here.
 *
 * `repositoryAddressSegments` returns segments precisely so it and its parser
 * are exact inverses — encoding is the URL layer's job, because Next hands a
 * route its params already decoded and a pair that encoded on one side only
 * could not round-trip.
 */
const encode = (segments: string | readonly string[]): string =>
  (typeof segments === "string" ? segments.split("/") : segments).map(encodeURIComponent).join("/");

/**
 * Every route in the app, in one place.
 *
 * Ids rather than a whole `Scene`, because linking somewhere needs less than
 * rendering it does — a design list has summaries, not documents, and would
 * otherwise have to build a scene it is not going to draw.
 */
const toConnectQuery = (host: string | undefined, returnTo: string | undefined): string => {
  const query = new URLSearchParams({
    ...(host !== undefined && { host }),
    ...(returnTo !== undefined && { returnTo }),
  }).toString();
  return query === "" ? "" : `?${query}`;
};

export const sceneHref = {
  menu: () => "/home",
  scenarios: () => "/scenarios",
  scenario: (scenarioId: string) => `/scenarios/${scenarioId}`,
  connections: () => "/connections",
  designs: () => "/designs",
  designImport: () => "/designs/import",
  /**
   * The window of a new design, over the start page. With a starter, it makes the design at once and
   * replaces itself with the design's address.
   */
  newDesign: (starterId?: string) =>
    starterId === undefined
      ? "/designs/new"
      : `/designs/new?starter=${encodeURIComponent(starterId)}`,
  /** The window of a new design again, with the title that was typed before the way out. */
  newDesignTitled: (title: string) => `/designs/new?title=${encodeURIComponent(title)}`,
  host: (host: string) =>
    `${sceneHref.designs()}/${encode(buildDesignAddressSegments({ kind: "host", host }))}`,
  /** The designs in one home in this browser: `public` for the shared one, or an account's login. */
  localStore: (addressSegment: string) => `/designs/local/${encode(addressSegment)}`,
  /**
   * A design in this browser, by its name. The store is ONE segment, so nothing is ambiguous about
   * where it stops and the design begins, and no separator is needed.
   */
  localDesign: (addressSegment: string, name: string) =>
    `/designs/local/${encode(addressSegment)}/${encode(name)}`,
  repository: (host: string, projectPath: string) =>
    `${sceneHref.designs()}/${encode(buildDesignAddressSegments({ kind: "repository", host, projectPath }))}`,
  repositoryDesign: (host: string, projectPath: string, name: string) =>
    `${sceneHref.designs()}/${encode(buildDesignAddressSegments({ kind: "design", host, projectPath, designName: name }))}`,
  /** The sign-in page, which comes back to `returnTo`, a path of this app. */
  signIn: (returnTo: string) => `/sign-in?callbackUrl=${encodeURIComponent(returnTo)}`,
  /** Starts a connection. It comes back to `returnTo`, or to Connections. */
  connect: (gitProvider: string, host?: string, returnTo?: string) =>
    `/connect/${gitProvider}${toConnectQuery(host, returnTo)}`,
  /** The choice of repositories, at the Git provider. It comes back to `returnTo`, or to the host. */
  chooseRepositories: (gitProvider: string, host: string, returnTo?: string) =>
    `/connect/${gitProvider}/repositories${toConnectQuery(host, returnTo)}`,
} as const;
