import { designAddressSegments } from "@/git-provider/repository";

import type { Design } from "kzkt/design/design";
import type { HistoryEntry } from "kzkt/design/history";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The scenes, and where each one lives.
 *
 * A scene is a screen you are on. There are three now — Phase 9
 * removed `"draft"` along with the local-only canvas it named, since every
 * document lives in Postgres and there is no signed-out mode. The App Router
 * is the manager that switches between the ones that remain — this module is
 * what it switches *between*: the names, the payload each carries, and the
 * one table of routes they answer to.
 *
 * `Scene` used to be the name of the document the user draws. That is a
 * `Design` now, for the reason this file exists: a scene is where you are, not
 * what you made. SCHEMA records the swap.
 */

/**
 * A design opened from the cloud: the row's id, and the document to start from.
 *
 * The workload is absent for a design saved before it was stored, not for one
 * that has none — every solve needs a workload, so the provider supplies a
 * default rather than treating this as an empty traffic model.
 */
export type OpenDesign = OpenDesignDocument & DesignHome;

/**
 * Where a design is kept, which also says where its edits go. A repository and the tab are never
 * both a design's home.
 */
type DesignHome =
  | { repository?: RepositoryHome | undefined; unsaved?: undefined }
  | { unsaved: UnsavedHome; repository?: undefined };

/** A visitor's design, kept in this tab until they sign in (ADR-046). */
export interface UnsavedHome {
  /** The last segment of its address, and its key in the tab. */
  name: string;
}

interface OpenDesignDocument {
  id: string;
  design: Design;
  workload?: WorkloadInput | undefined;
  /**
   * A window of the design's persisted history, and the design it starts from
   * (Phase 16). Absent for a design nobody has edited since the
   * log existed — there is nothing to seed, and the store starts its own.
   *
   * A window rather than the whole log because the store copies `history` on
   * every dispatch; the panel pages the rest from the server.
   */
  history?: DesignHistorySeed | undefined;
}

/**
 * A design's repository home, as much of it as the client needs.
 *
 * **The remote is optional, and absent is a real state.** `git init` with no
 * remote is a repository with zero destinations, which `ROADMAP.md` records as
 * the case that makes a first run good and Phase 32 settled as a
 * repository rather than an absence. Every local operation — writing a file,
 * committing, branching, bundling — takes a repository id and never asks
 * whether it has one. Only push does, which is exactly what that decision
 * predicted. Phase 33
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

/**
 * A scenario arrives as an id rather than the document, because the registry is
 * bundled into the client too (invariant 12) — the provider looks it up rather
 * than having it serialised across the server boundary on every navigation.
 *
 * `accountId` is who the attempt belongs to. It travels because the attempt
 * lives in this browser now rather than in a row the server could scope by
 * session — `scenario/storage/attempt.ts` has why it is keyed by account and
 * not merely by browser.
 *
 * A `"playground"` scene is a registry starter on the board for a visitor with no
 * account, and nothing reads or writes it (ADR-042).
 */
export type Scene =
  | { name: "menu" }
  | { name: "scenario"; scenarioId: string; accountId: string }
  | { name: "design"; design: OpenDesign }
  | { name: "playground"; starterId: string };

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
export const sceneHref = {
  menu: () => "/",
  scenarios: () => "/scenarios",
  scenario: (scenarioId: string) => `/scenarios/${scenarioId}`,
  /** The board with no account, which keeps nothing (ADR-042). */
  starters: () => "/playground",
  starter: (starterId: string) => `/playground/${starterId}`,
  connections: () => "/connections",
  /**
   * Everything a design can be reached through sits under one prefix.
   *
   * `/designs` is what this browser holds and `/designs/repositories` is what a
   * provider has — one prefix, still two pages. Phase 30 declined
   * merging the LISTS because a merged one needs an index cache and the
   * webhooks to invalidate it, and Phase 38 did not revisit that.
   */
  designs: () => "/designs",
  designImport: () => "/designs/import",
  /** Makes a design, blank or from a starter, and replaces itself with the design's address. */
  newDesign: (starterId?: string) =>
    starterId === undefined
      ? "/designs/new"
      : `/designs/new?starter=${encodeURIComponent(starterId)}`,
  /** The designs this tab keeps for a visitor (ADR-046). */
  unsavedDesigns: () => "/designs/unsaved",
  unsavedDesign: (name: string) => `/designs/unsaved/${encodeURIComponent(name)}`,
  /**
   * Repositories on one server.
   *
   * **What makes every prefix of a design's URL a page.** Drop the design and
   * you have the repository; drop the project path and you have this; drop the
   * host and you have what this browser holds. A truncated URL walks up rather
   * than 404ing, which is the property that decided against a `repositories/`
   * segment sitting in the middle of all of them. Phase 38
   */
  host: (host: string) =>
    `${sceneHref.designs()}/${encode(designAddressSegments({ kind: "host", host }))}`,
  /** A repository with no remote, and the designs in it. */
  localRepository: (repositoryId: string) => `/designs/local/${encode(repositoryId)}`,
  /**
   * A design in a repository with no remote.
   *
   * No separator, and the asymmetry with `repositoryDesign` is the reason: a
   * repository id is exactly ONE segment, so nothing is ambiguous about where
   * it stops and the design begins.
   */
  localDesign: (repositoryId: string, name: string) =>
    `/designs/local/${encode(repositoryId)}/${encode(name)}`,
  repository: (host: string, projectPath: string) =>
    `${sceneHref.designs()}/${encode(designAddressSegments({ kind: "repository", host, projectPath }))}`,
  /**
   * A design in somebody's repository, at the repository's own address.
   *
   * **The separator is a framework constraint before it is a convention.** Next
   * requires a catch-all to be a route's last segment, and a project path nests
   * on GitLab while a design name nests anywhere — so two variable-length paths
   * cannot both be route segments. Phase 30 recorded this as the
   * reason the design travelled as a query; Phase 38 keeps the constraint and
   * changes the answer, borrowing the `/-/` GitLab puts at exactly this
   * boundary.
   *
   * What travels is the design's NAME rather than its file path — the path
   * without the `*.design.yaml` extension, which FORMAT §3 makes its
   * identity anyway.
   */
  repositoryDesign: (host: string, projectPath: string, name: string) =>
    `${sceneHref.designs()}/${encode(designAddressSegments({ kind: "design", host, projectPath, design: name }))}`,
  connect: (gitProvider: string, host?: string) =>
    host === undefined
      ? `/connect/${gitProvider}`
      : `/connect/${gitProvider}?host=${encodeURIComponent(host)}`,
} as const;
