/**
 * Designs in Postgres become designs in git repositories, history intact.
 *
 * **A script rather than a feature**, because there is one user and a migration
 * screen for an audience of one is the wrong thing to build. The judgement it
 * would have offered — which designs are worth keeping, and where each one goes
 * — is made at a prompt instead, in the same order. `docs/MILESTONE-34.md`.
 *
 * **The history replays as commits, one per entry.** Phase 15 made every
 * mutation a `Command` with a hand-authored label and Phase 16 persisted them,
 * so `scaled it to 6` and `applied fix: retry.without-timeout` are already the
 * sentences a `git log` wants. Squashing that into one "Migrated from KZKT" at
 * the moment it finally becomes a git history would throw away the thing that
 * makes this better than an export.
 *
 * **Real git, on a real disk.** A Node script cannot write to IndexedDB, which
 * rules out a repository in the browser and then turns out to reveal the
 * browser was never the right destination: `git init`, write, commit, and
 * `git push` sends it wherever. The commits carry real dates and real authors
 * and are the objects `git log` reads, because they are git's objects.
 *
 * **The author is the person; the committer is this script.** That is what the
 * split is for — `git am` and `git rebase` use it the same way — and it is why
 * nothing is stamped into the FILE. `docs/FORMAT.md` §5.2 reserves
 * `meta.writtenBy` for a schema migration (§8.4), and a design that never
 * changed format claiming one would make the two provenances indistinguishable.
 * Where these commits came from is a fact about the commits, so it lives in
 * them: `git log --format=fuller` says `kzkt <migration@kzkt.invalid>`, and the
 * root commit's trailer names the row.
 *
 * **It reads and never deletes.** Phase 35 drops the tables, after somebody has
 * looked at the repositories and agreed they are right.
 *
 *   tsx scripts/migrate-designs-to-git.ts                        what is in the table
 *   tsx scripts/migrate-designs-to-git.ts <design>...           replay and verify only
 *   tsx scripts/migrate-designs-to-git.ts <design>... --out DIR and write the repositories
 *
 * A `<design>` is a row's id, a unique prefix of one, or its exact title. There
 * is no `--dry-run`: without somewhere to write, that is what this does.
 *
 * Cannot reuse `getPrisma()` or `storage/design/`, for the reason
 * `migrate-traffic-segments.ts` records: both open with `import "server-only"`,
 * which throws outside the `"react-server"` export condition that a plain `tsx`
 * invocation never sets. It builds its own client, as `prisma.config.ts` does.
 */
import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { canonicalDesignForm } from "../packages/kzkt/src/design/canonical-form";
import { applyCommand } from "../packages/kzkt/src/design/commands";
import { Design } from "../packages/kzkt/src/design/design";
import { toDesignName } from "../packages/kzkt/src/design/format/discover";
import { toDesignDocument } from "../packages/kzkt/src/design/format/document";
import { toDesignText } from "../packages/kzkt/src/design/format/text";
import { Command } from "../packages/kzkt/src/design/history";
import { WorkloadInput } from "../packages/kzkt/src/simulation/workload";
import { commitMessage, draftCommitMessage } from "../src/git-provider/commit-message";
import { designPathForTitle } from "../src/git-provider/design-path";

/** Who a commit is attributed to. Both halves are nullable in the table. */
export interface Person {
  name: string | null;
  email: string | null;
}

/** A design's row, as this script reads it. */
export interface DesignRow {
  id: string;
  title: string;
  design: unknown;
  workload: unknown;
  createdAt: Date;
  owner: Person;
}

/**
 * One history entry.
 *
 * **`snapshot` is the design BEFORE this entry's command**, which is
 * `storage/design/history.ts`'s convention and the opposite of the store's.
 * That is what makes position 1's snapshot the design as created — the one
 * position no entry holds, and the only place a replay can start.
 */
export interface EntryRow {
  logPosition: number;
  createdAt: Date;
  command: unknown;
  label: string;
  snapshot: unknown;
  author: Person | null;
}

/** One commit, fully decided. No clock, no filesystem — the writer supplies both. */
export interface PlannedCommit {
  message: string;
  /** The whole design file as it stood after this commit. */
  text: string;
  author: Person;
  /** The moment the edit was made, not the moment it is being migrated. */
  date: Date;
}

export type MigrationPlan =
  | { kind: "planned"; designPath: string; commits: PlannedCommit[] }
  /**
   * The replay did not produce the design in the table, and the repository is
   * not written.
   *
   * Stopping is the answer rather than falling back to a single snapshot
   * commit: a repository with one commit in it looks complete, and the whole
   * reason to prefer this over an export is the record. The design stays in the
   * table, unmigrated, which is where a person can go and look.
   */
  | { kind: "stopped"; at: number; reason: string };

type Replay =
  { kind: "replayed"; designs: Design[] } | { kind: "stopped"; at: number; reason: string };

const toReason = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/**
 * The design after each entry, in order, or the entry that would not apply.
 *
 * A `reduce` carrying its own failure rather than a loop with a break: the
 * whole function is then pure and total, and the test can hand it an entry that
 * cannot apply without arranging for a throw to be caught somewhere.
 */
const replayEntries = (base: Design, entries: readonly EntryRow[]): Replay =>
  entries.reduce<Replay>(
    (sofar, entry) => {
      if (sofar.kind === "stopped") return sofar;
      const previous = sofar.designs.at(-1) ?? base;

      try {
        const next = applyCommand(previous, Command.parse(entry.command)).design;
        return { kind: "replayed", designs: [...sofar.designs, next] };
      } catch (cause) {
        return {
          kind: "stopped",
          at: entry.logPosition,
          reason: `"${entry.label}" no longer applies — ${toReason(cause)}`,
        };
      }
    },
    { kind: "replayed", designs: [] },
  );

/**
 * A commit body at git's width. Every other message here is one line and does
 * not need it; this is the only one long enough for a terminal to mangle.
 */
const wrapped = (body: string): string =>
  body
    .split(" ")
    .reduce<string[]>((lines, word) => {
      const line = lines.at(-1);
      if (line === undefined || `${line} ${word}`.length > 72) return [...lines, word];
      return [...lines.slice(0, -1), `${line} ${word}`];
    }, [])
    .join("\n");

/**
 * What the root commit says, and it is the only place the migration speaks.
 *
 * A reader meeting this repository later has no other way to know these commits
 * were replayed out of a database, and the trailer names the row so it can
 * still be found while the table exists.
 */
const openingMessage = (row: DesignRow, entryCount: number): string => {
  const body =
    entryCount === 0
      ? "Migrated out of KZKT's database. This design had no recorded history, so this commit is the design as the table held it."
      : `The design as it was created, before the ${String(entryCount)} edits that follow. Migrated out of KZKT's database, where the history was a table of commands; every one of them is a commit after this.`;

  return `Add design: ${row.title}\n\n${wrapped(body)}\n\nKZKT-Design-Id: ${row.id}`;
};

/**
 * A row and its log, as the commits that would be written.
 *
 * Pure: same row, same commits, down to the bytes of every file. The filesystem
 * and the clock belong to `writeRepository`.
 *
 * **The workload is written into every commit, unchanged.** It is not part of
 * the `Design` (invariant 4) and no history entry touches it, so there is no
 * record of when it changed. A constant claims nothing; introducing it in the
 * last commit would invent an edit that did not happen.
 */
export const planMigration = (row: DesignRow, entries: readonly EntryRow[]): MigrationPlan => {
  const stored = Design.parse(row.design);
  const workload = row.workload === null ? undefined : WorkloadInput.parse(row.workload);
  const designPath = designPathForTitle(row.title);
  const toFile = (design: Design): string => toDesignText(toDesignDocument(design, workload));

  const opening = {
    message: openingMessage(row, entries.length),
    author: row.owner,
    date: row.createdAt,
  };

  const first = entries[0];
  if (first === undefined) {
    return { kind: "planned", designPath, commits: [{ ...opening, text: toFile(stored) }] };
  }

  if (first.snapshot === null || first.snapshot === undefined) {
    return {
      kind: "stopped",
      at: 1,
      reason: "position 1 carries no snapshot, so there is no design to replay from",
    };
  }

  const base = Design.parse(first.snapshot);
  const replay = replayEntries(base, entries);
  if (replay.kind === "stopped") return replay;

  const tip = replay.designs.at(-1);
  if (tip === undefined || canonicalDesignForm(tip) !== canonicalDesignForm(stored)) {
    return {
      kind: "stopped",
      at: entries.length,
      reason: "the replayed design is not the design in the table",
    };
  }

  const commits = entries.map((entry, index) => ({
    // The label is already a human sentence; `commit-message.ts` owns the one
    // difference, which is that a commit subject starts one.
    message: commitMessage(
      draftCommitMessage([
        {
          logPosition: entry.logPosition,
          createdAt: entry.createdAt.toISOString(),
          command: Command.parse(entry.command),
          label: entry.label,
        },
      ]),
    ),
    text: toFile(replay.designs[index] ?? base),
    author: entry.author ?? row.owner,
    date: entry.createdAt,
  }));

  return {
    kind: "planned",
    designPath,
    commits: [{ ...opening, text: toFile(base) }, ...commits],
  };
};

/**
 * A name and an address git will take.
 *
 * `.invalid` is the TLD reserved for exactly this: an account with no email is
 * given an address that is guaranteed never to reach anybody, rather than a
 * plausible one that might.
 */
const identity = (person: Person): { name: string; email: string } => ({
  name: person.name ?? person.email?.split("@")[0] ?? "Unknown",
  email: person.email ?? "unknown@kzkt.invalid",
});

/** This script, as git sees it. The committer is a mechanism, not a person. */
const COMMITTER = { name: "kzkt", email: "migration@kzkt.invalid" };

const git = (cwd: string, args: string[], env: Record<string, string> = {}): void => {
  execFileSync("git", args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "ignore", "inherit"],
  });
};

type PlannedMigration = Extract<MigrationPlan, { kind: "planned" }>;

/**
 * The plan, on disk, as a repository.
 *
 * **`--allow-empty`, so entries and commits stay one to one.** Seven of the
 * eighty-two in `Untitled design` are empty, and every one of them is a drag of
 * less than half a pixel: `docs/FORMAT.md` §4 rounds `x` and `y` to integers,
 * so a sub-pixel move is a real edit that the file cannot express. The entry is
 * what happened; a log whose count silently disagrees with the table would hide
 * a difference nobody could then find.
 *
 * `commit.gpgsign=false` because a signing key configured globally would prompt
 * a hundred and forty-six times, and these are not this machine's commits to
 * sign.
 */
const writeRepository = (directory: string, plan: PlannedMigration): void => {
  mkdirSync(directory, { recursive: true });
  git(directory, ["init", "--quiet", "--initial-branch=main"]);

  const filePath = join(directory, plan.designPath);
  mkdirSync(dirname(filePath), { recursive: true });

  plan.commits.forEach((commit) => {
    const author = identity(commit.author);
    writeFileSync(filePath, commit.text, "utf8");
    git(directory, ["add", "--all"]);
    git(
      directory,
      [
        "-c",
        "commit.gpgsign=false",
        "commit",
        "--allow-empty",
        "--quiet",
        "--message",
        commit.message,
      ],
      {
        GIT_AUTHOR_NAME: author.name,
        GIT_AUTHOR_EMAIL: author.email,
        GIT_AUTHOR_DATE: commit.date.toISOString(),
        GIT_COMMITTER_NAME: COMMITTER.name,
        GIT_COMMITTER_EMAIL: COMMITTER.email,
      },
    );
  });
};

/**
 * A row with its history, and the name it would get on disk.
 *
 * `scenarioId` rides along because a scenario attempt is not a design somebody
 * keeps: `designs.ts` already excludes it from the designs list as scratch
 * state, and Phase 26 settled that an attempt dies with the tab. It is listed,
 * and refused if named.
 */
interface Candidate {
  row: DesignRow;
  scenarioId: string | null;
  entryCount: number;
}

const readCandidates = async (prisma: PrismaClient): Promise<Candidate[]> => {
  const rows = await prisma.design.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      title: true,
      design: true,
      workload: true,
      createdAt: true,
      scenarioId: true,
      user: { select: { name: true, email: true } },
      _count: { select: { revisions: true } },
    },
  });

  return rows.map((row) => ({
    row: {
      id: row.id,
      title: row.title,
      design: row.design,
      workload: row.workload,
      createdAt: row.createdAt,
      owner: { name: row.user.name, email: row.user.email },
    },
    scenarioId: row.scenarioId,
    entryCount: row._count.revisions,
  }));
};

const readEntries = async (prisma: PrismaClient, designId: string): Promise<EntryRow[]> => {
  const rows = await prisma.designHistoryEntry.findMany({
    where: { designId },
    orderBy: { logPosition: "asc" },
    select: {
      logPosition: true,
      createdAt: true,
      command: true,
      label: true,
      snapshot: true,
      author: { select: { name: true, email: true } },
    },
  });

  return rows.map((row) => ({
    logPosition: row.logPosition,
    createdAt: row.createdAt,
    command: row.command,
    label: row.label,
    snapshot: row.snapshot,
    author: row.author,
  }));
};

/**
 * The directory a design's repository gets — the design's own name.
 *
 * `toDesignName` is the exact inverse of the `toDesignPath` inside
 * `designPathForTitle`, which is what makes the directory and the file agree
 * without either knowing the extension.
 */
const repositoryName = (title: string): string => toDesignName(designPathForTitle(title));

const listCandidates = (candidates: readonly Candidate[]): void => {
  console.log(`${String(candidates.length)} designs in the table.\n`);

  candidates.forEach((candidate) => {
    const note =
      candidate.scenarioId === null
        ? `${String(candidate.entryCount)} entries`
        : "a scenario attempt";
    console.log(
      `  ${candidate.row.id.slice(0, 8)}  ${candidate.row.title.padEnd(24)}  ${note.padEnd(20)}  ${candidate.row.owner.name ?? "—"}`,
    );
  });

  console.log(
    "\nReplay one to check it, then again with --out to write it:\n" +
      "  tsx scripts/migrate-designs-to-git.ts <id-or-title>\n" +
      "  tsx scripts/migrate-designs-to-git.ts <id-or-title> --out ../kzkt-designs",
  );
};

/** An id, a unique prefix of one, or an exact title. */
const select = (candidates: readonly Candidate[], selector: string): Candidate | string => {
  const matched = candidates.filter(
    (candidate) => candidate.row.id.startsWith(selector) || candidate.row.title === selector,
  );

  const only = matched[0];
  if (only === undefined) return `${selector}: no design matches`;
  if (matched.length > 1) return `${selector}: matches ${String(matched.length)} designs`;
  if (only.scenarioId !== null) {
    return `${selector}: a scenario attempt, which is scratch state rather than a design`;
  }
  return only;
};

/** Refused rather than merged into: a half-written repository is worse than none. */
const isOccupied = (directory: string): boolean =>
  existsSync(directory) && readdirSync(directory).length > 0;

type Outcome = "migrated" | "verified" | "failed";

const migrateOne = async (
  prisma: PrismaClient,
  candidate: Candidate,
  outDirectory: string | undefined,
): Promise<Outcome> => {
  const { row } = candidate;
  const entries = await readEntries(prisma, row.id);
  const plan = planMigration(row, entries);

  if (plan.kind === "stopped") {
    console.error(`${row.title}: stopped at position ${String(plan.at)} — ${plan.reason}`);
    return "failed";
  }

  const commitCount = String(plan.commits.length);
  if (outDirectory === undefined) {
    console.log(
      `${row.title}: ${commitCount} commits, and the last one is the design in the table`,
    );
    return "verified";
  }

  const directory = resolve(outDirectory, repositoryName(row.title));
  if (isOccupied(directory)) {
    console.error(`${row.title}: ${directory} already has something in it`);
    return "failed";
  }

  writeRepository(directory, plan);
  console.log(`${row.title}: ${commitCount} commits in ${directory}`);
  return "migrated";
};

/**
 * The arguments, split into the flag's value and everything else.
 *
 * By INDEX rather than by value: filtering the value out by equality would also
 * drop a design whose title happened to be the same string.
 */
const readArguments = (
  argv: readonly string[],
): { out: string | undefined; selectors: string[] } => {
  const at = argv.indexOf("--out");
  if (at === -1) return { out: undefined, selectors: [...argv] };

  return {
    out: argv[at + 1],
    selectors: argv.filter((_, index) => index !== at && index !== at + 1),
  };
};

async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_URL"];
  if (databaseUrl === undefined) {
    console.error("DATABASE_URL is not set — nothing to migrate out of.");
    process.exitCode = 1;
    return;
  }

  const { out: outDirectory, selectors } = readArguments(process.argv.slice(2));
  if (process.argv.includes("--out") && outDirectory === undefined) {
    console.error("--out needs a directory to write into.");
    process.exitCode = 1;
    return;
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const candidates = await readCandidates(prisma);

  if (selectors.length === 0) {
    listCandidates(candidates);
    await prisma.$disconnect();
    return;
  }

  const selected = selectors.map((selector) => select(candidates, selector));
  const refusals = selected.filter((each): each is string => typeof each === "string");
  refusals.forEach((refusal) => {
    console.error(refusal);
  });

  const outcomes: Outcome[] = [];
  for (const candidate of selected) {
    if (typeof candidate === "string") continue;
    outcomes.push(await migrateOne(prisma, candidate, outDirectory));
  }

  await prisma.$disconnect();

  const failed = refusals.length + outcomes.filter((outcome) => outcome === "failed").length;
  const migrated = outcomes.filter((outcome) => outcome === "migrated").length;
  const verified = outcomes.filter((outcome) => outcome === "verified").length;
  console.log(
    `\n${String(migrated)} migrated, ${String(verified)} verified, ${String(failed)} failed.` +
      (outDirectory === undefined && verified > 0 ? " Pass --out to write them." : ""),
  );

  if (failed > 0) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1] ?? ""}`) {
  await main();
}
