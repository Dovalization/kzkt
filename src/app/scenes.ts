import type { Design } from "kzkt/design/design";
import type { HistoryEntry } from "kzkt/design/history";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The scenes, and where each one lives.
 *
 * A scene is a screen you are on. There are three now — `docs/MILESTONE-9.md`
 * removed `"draft"` along with the local-only canvas it named, since every
 * document lives in Postgres and there is no signed-out mode. The App Router
 * is the manager that switches between the ones that remain — this module is
 * what it switches *between*: the names, the payload each carries, and the
 * one table of routes they answer to.
 *
 * `Scene` used to be the name of the document the user draws. That is a
 * `Design` now, for the reason this file exists: a scene is where you are, not
 * what you made. `docs/SCHEMA.md` records the swap.
 */

/**
 * A design opened from the cloud: the row's id, and the document to start from.
 *
 * The workload is absent for a design saved before it was stored, not for one
 * that has none — every solve needs a workload, so the provider supplies a
 * default rather than treating this as an empty traffic model.
 */
export interface OpenDesign {
  id: string;
  design: Design;
  workload?: WorkloadInput | undefined;
  /**
   * A window of the design's persisted history, and the design it starts from
   * (`docs/MILESTONE-16.md`). Absent for a design nobody has edited since the
   * log existed — there is nothing to seed, and the store starts its own.
   *
   * A window rather than the whole log because the store copies `history` on
   * every dispatch; the panel pages the rest from the server.
   */
  history?: DesignHistorySeed | undefined;
  /**
   * Where this design lives, when it lives in a repository rather than in
   * Postgres.
   *
   * Its presence is what switches the sink: a design with one commits, a design
   * without one saves a row. **Never both** — invariant 12's interim clause
   * says a design has exactly one home at a time, and this field is where that
   * is true or false rather than a rule somebody remembers.
   */
  repository?: RepositoryHome | undefined;
}

/**
 * A design's repository home, as much of it as the client needs.
 *
 * **The remote is optional, and absent is a real state.** `git init` with no
 * remote is a repository with zero destinations, which `ROADMAP.md` records as
 * the case that makes a first run good and `docs/MILESTONE-32.md` settled as a
 * repository rather than an absence. Every local operation — writing a file,
 * committing, branching, bundling — takes a repository id and never asks
 * whether it has one. Only push does, which is exactly what that decision
 * predicted. `docs/MILESTONE-33.md`
 *
 * It mirrors `Repository.remote?` one context over, deliberately: the same
 * shape means the same thing on both sides of the boundary.
 */
export interface RepositoryHome {
  /**
   * The directory this design's working copy lives in.
   *
   * Carried rather than derived, because only a design WITH a remote has an
   * address to derive one from. `toRepositoryId` computes it on the server for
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
  /**
   * Who local commits are authored as.
   *
   * Phase 29 settled that a commit says the USER wrote it rather than a bot,
   * which is Phase 16's authored history translated rather than dropped. The
   * push carries the token's identity on its own; a LOCAL commit has no token
   * to act under, so the identity travels as a value — read from the session on
   * the server, the way `AccountPanel` already hands the menu plain strings.
   */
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
  branch: string;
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

/**
 * A scenario arrives as an id rather than the document, because the registry is
 * bundled into the client too (invariant 12) — the provider looks it up rather
 * than having it serialised across the server boundary on every navigation.
 *
 * `accountId` is who the attempt belongs to. It travels because the attempt
 * lives in this browser now rather than in a row the server could scope by
 * session — `scenario/storage/attempt.ts` has why it is keyed by account and
 * not merely by browser.
 */
export type Scene =
  | { name: "menu" }
  | { name: "scenario"; scenarioId: string; accountId: string }
  | { name: "design"; design: OpenDesign };

/**
 * The two that are a canvas. `menu` is the one that is not, and saying so in
 * the type is what stops `Workspace` being handed a screen it cannot draw.
 */
export type CanvasScene = Exclude<Scene, { name: "menu" }>;

/**
 * Every route in the app, in one place.
 *
 * Ids rather than a whole `Scene`, because linking somewhere needs less than
 * rendering it does — a design list has summaries, not documents, and would
 * otherwise have to build a scene it is not going to draw.
 */
export const sceneHref = {
  menu: () => "/",
  scenarios: () => "/scenarios",
  scenario: (scenarioId: string) => `/scenarios/${scenarioId}`,
  designs: () => "/designs",
  design: (designId: string) => `/designs/${designId}`,
  connections: () => "/connections",
  repositories: () => "/repositories",
  /** What this browser holds, as opposed to what a provider has. */
  workspace: () => "/workspace",
  /**
   * A design in a repository with no remote.
   *
   * Its own route rather than the repository one with blanks in it: that route
   * is keyed by provider, host and project path, and a design with no remote
   * has none of the three. The design still travels as a query for the reason
   * `repositoryDesign` records — a catch-all must be a route's last segment.
   */
  localDesign: (repositoryId: string, name: string) =>
    `/workspace/${repositoryId}?design=${encodeURIComponent(name)}`,
  repository: (gitProvider: string, host: string, projectPath: string) =>
    `/repositories/${gitProvider}/${host}/${projectPath}`,
  /**
   * The design travels as a QUERY, and that is Next's constraint rather than a
   * preference. A catch-all must be the last segment of a route, so a URL
   * cannot hold two variable-length paths — and a repository path nests
   * (GitLab) while a design path nests (any depth in the tree). One of them has
   * to leave the path, and the repository is the one that identifies the route.
   *
   * What it carries is the design's NAME rather than its file path — the path
   * without the `*.design.yaml` extension, which §3 says is its identity
   * anyway. The two are
   * exact inverses, so nothing is lost, and `?design=systems/checkout` is a URL
   * somebody can read where `?path=systems%2Fcheckout%2Fdesign.yaml` was not.
   */
  repositoryDesign: (gitProvider: string, host: string, projectPath: string, name: string) =>
    `/repositories/design/${gitProvider}/${host}/${projectPath}?design=${encodeURIComponent(name)}`,
  connect: (gitProvider: string, host?: string) =>
    host === undefined
      ? `/connect/${gitProvider}`
      : `/connect/${gitProvider}?host=${encodeURIComponent(host)}`,
} as const;
