"use client";

import { ArrowDown, ArrowUp, GitBranch, HardDrive, TriangleAlert } from "lucide-react";

import { useRepositoryBinding } from "@/components/canvas/design-provider";
import { StatusItem } from "@/components/canvas/status-bar";
import { Spinner } from "@/components/ui/spinner";
import { TEXT_TONE } from "@/shared/lib/colours";
import { needsAttention } from "@/workspace/local-repository-state";

import type { Tone } from "@/shared/lib/colours";
import type { LocalRepositoryState } from "@/workspace/local-repository-state";

/**
 * Where this design stands with its repository. Marks only — nothing here
 * writes.
 *
 * **It was 641 lines and a popover holding the entire git UI**, which is what a
 * status bar becomes when it is the only place a control can go: branch
 * switcher, commit message, changed files, commit, branch, publish, bundle. A
 * status bar says how things stand. Phase 38.5 gave uncommitted work a tab of
 * its own and everything that writes went with it, including the push this
 * file's own `↑N` used to perform. `docs/MILESTONE-38.5.md`
 *
 * **Three items in an editor's status bar**, and the shape is borrowed on
 * purpose: the branch with a `*` when the tree is dirty, an arrow with a count
 * when work has not travelled, and — only when something is actually wrong —
 * the words to say what. Anyone who has used an editor reads the first two
 * without being told. `docs/MILESTONE-33.md`
 *
 * **It was a sentence in the header, and the sentence said less.** "Only on
 * this device" is seven states collapsed into one label, so the two axes Phase
 * 32 split apart — is it committed, has it travelled — arrived back at the
 * reader fused: a design with uncommitted edits AND an unpushed commit read as
 * "Uncommitted" and the unpushed commit was invisible behind it. A `*` and an
 * `↑1` are two marks for two facts, in the space the sentence took.
 *
 * The word survives for the two states that need it. `needsAttention` is the
 * existing answer to which those are, and everything below it stays quiet —
 * `docs/DESIGN.md`'s "advisory must not nag", applied to the chrome.
 *
 * Absent entirely for a design with no repository — `useRepositoryBinding`
 * answers `null` for a scenario attempt, which is the one document left that
 * has none.
 */

const LABEL: Record<LocalRepositoryState, string> = {
  saved: "Pushed",
  uncommitted: "Uncommitted",
  unpushed: "Only on this device",
  pushing: "Pushing…",
  behind: "Branch moved",
  conflicted: "Edits not reapplied",
  unreachable: "Cannot reach the repository",
  absent: "Not on this branch",
};

/**
 * The ramp, borrowed rather than invented: the same tokens a node's status
 * wears, because "this needs attention" is one idea and the app should say it
 * one way.
 *
 * `undefined` for `uncommitted`, which inherits the button's own colour: that
 * is the ordinary condition of editing and the work is on a disk, so painting
 * it would put a coloured mark on screen for most of every session — and an
 * indicator that is always lit is one nobody reads when it finally means
 * something.
 *
 * **`unpushed` IS painted, and dimly on purpose.** It is the state the
 * milestone's risk section is about — a browser can evict storage, and the
 * account does not carry the work — so it must never be silent. It is still not
 * `needsAttention`: a normal step on the way, shown rather than warned about.
 */
const TONE: Record<LocalRepositoryState, Tone | undefined> = {
  saved: "status-idle",
  uncommitted: undefined,
  unpushed: "status-queueing",
  pushing: undefined,
  behind: "status-queueing",
  conflicted: "status-saturated",
  unreachable: "status-saturated",
  absent: "status-saturated",
};

/** `git status`'s own letters, which a reader of a diff already knows. */
const toneClass = (state: LocalRepositoryState): string | undefined => {
  const tone = TONE[state];
  return tone === undefined ? undefined : TEXT_TONE[tone];
};

interface TravelStateProps {
  state: LocalRepositoryState;
  unpushed: number;
  /** What went wrong, in the provider's own words. Shown on hover. */
  failure: string | undefined;
  /** Whether there is anywhere to push at all. */
  hasRemote: boolean;
}

export function RepositoryIndicator() {
  const repository = useRepositoryBinding();
  if (!repository) return null;

  const { state, failure, changes, branch, unpushed, hasRemote } = repository.snapshot;

  return (
    <>
      {/*
        The branch, with a `*` for a tree that differs from its last commit.

        Not a word, and not a count: an editor has taught everyone this mark
        already, and the whole of what it says is "there is something here you
        have not committed" — which is exactly the state's own meaning.
      */}
      <StatusItem aria-label={`${LABEL[state]} — ${branch}`}>
        <GitBranch aria-hidden className="size-3.5 text-muted-foreground" />
        <span>
          {branch}
          {changes.length > 0 && "*"}
        </span>
      </StatusItem>

      <TravelState state={state} unpushed={unpushed} failure={failure} hasRemote={hasRemote} />
    </>
  );
}

/**
 * Whether the work has travelled — the other half of the branch item.
 *
 * **Two facts, two marks.** `*` says the tree differs from its last commit;
 * this says the commits differ from the remote. They were one label before, so
 * a design with both read as "Uncommitted" and the unpushed commit was
 * invisible behind it. `docs/MILESTONE-33.md`
 *
 * **Silent when there is nothing to say**, which an editor's own sync item is
 * not — it shows a glyph permanently, and pressing it fetches. There is nothing
 * to fetch here that a refresh does not already bring, so a permanent control
 * would be chrome that looks like a control. `docs/DESIGN.md`'s rule about
 * advisories applies to the frame as much as to findings.
 *
 * The words come back for the two states somebody has to act on, and
 * `needsAttention` is where this codebase already decides which those are.
 */
function TravelState({ state, unpushed, failure, hasRemote }: TravelStateProps) {
  /*
   * No remote is not a failed push, and it is not `unpushed` either.
   *
   * `unpushed` reads "committed here, and nowhere else", which is a step on the
   * way somewhere. With no remote there is no somewhere — clearing this
   * browser's storage takes the work with it — so it takes the loud tone and
   * the same mark the workspace surface uses, rather than an arrow pointing at
   * nothing.
   */
  if (!hasRemote) {
    return (
      <StatusItem
        className={TEXT_TONE["status-saturated"]}
        title="Nothing outside this browser has a copy of this."
      >
        <HardDrive aria-hidden className="size-3.5" />
        No remote
      </StatusItem>
    );
  }

  /*
   * The binding's own state, not a local flag.
   *
   * This read `isPushing || state === "pushing"` when the indicator owned the
   * push button, and the left half was always redundant: `toLocalRepositoryState`
   * derives `pushing` from the same `isPushing` the binding publishes. Pushing
   * moved to the Changes tab at Phase 38.5, which made the redundancy visible by
   * making the local flag impossible.
   */
  if (state === "pushing") {
    return (
      <StatusItem className="text-muted-foreground">
        <Spinner aria-hidden className="size-3.5" />
        Pushing
      </StatusItem>
    );
  }

  return (
    <>
      {/*
        How much is here, and — separately — why it has not left.

        **Both, when both are true.** A push that fails leaves commits stranded
        AND a reason, and showing only the reason answers "what went wrong"
        while hiding "how much of my work is this about". They were one item
        until a story made the difference visible: after a failed push the bar
        said "Cannot reach the repository" and nothing said `1`.
      */}
      {unpushed > 0 && (
        <StatusItem
          className={toneClass(state)}
          aria-label={`${unpushed.toString()} ${unpushed === 1 ? "commit" : "commits"} not pushed`}
        >
          <ArrowUp aria-hidden className="size-3.5" />
          {unpushed}
        </StatusItem>
      )}

      {state === "behind" && (
        <StatusItem className={toneClass(state)} aria-label="The branch moved on the remote">
          <ArrowDown aria-hidden className="size-3.5" />
        </StatusItem>
      )}

      {needsAttention(state) && (
        <StatusItem
          className={toneClass(state)}
          aria-label={LABEL[state]}
          // The detail on hover, the way an editor's status item carries it.
          // The panel has it too, and this is the version you get without
          // opening anything.
          {...(failure === undefined ? {} : { title: failure })}
        >
          <TriangleAlert aria-hidden className="size-3.5" />
          {LABEL[state]}
        </StatusItem>
      )}
    </>
  );
}

/**
 * The commit the current branch was last seen at on the remote.
 *
 * **Beside the branch name rather than in it**, which is `branch @ commit` —
 * the shape a git user reads without being told. It follows HEAD, so a design
 * on `sale-prep-2026` shows that branch's commit and not the default branch's.
 * The server-rendered one did the latter, which nobody could see until the bar
 * printed both.
 *
 * Seven characters, git's own abbreviation. The full forty says nothing more to
 * a reader who is going to compare it by eye.
 */
export function CommitItem() {
  const repository = useRepositoryBinding();
  if (!repository) return null;

  const { remoteSha } = repository.snapshot;
  if (remoteSha === "") return null;

  return <StatusItem className="text-muted-foreground-subtle">@{remoteSha.slice(0, 7)}</StatusItem>;
}
