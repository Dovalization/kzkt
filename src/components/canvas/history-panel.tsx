"use client";

import { CommitLog } from "./commit-log";
import { useRepositoryBinding } from "./design-provider";
import { WorkingTree } from "./working-tree";

/**
 * Where this design has been, as one story.
 *
 * **Two tabs became one, which is a stronger answer to the gate's objection
 * than splitting was.** `docs/MILESTONE-37.md` called three tabs "a third
 * account of the same thing" and asked for two, split on committed versus
 * uncommitted. Building that split raised the obvious question — what IS the
 * difference — and the honest answer made the case for merging: one tab telling
 * one story is fewer accounts than two, not more. `docs/MILESTONE-38.5.md`
 *
 * **Git is the mental model, so git's two subjects are the only two here:** the
 * working tree, and the commits behind it. Newest first, in the order the
 * questions get asked:
 *
 * 1. which branch, and the actions that change it
 * 2. what the working tree holds that the last commit does not
 * 3. the message, and the commit that turns 2 into 4
 * 4. what is already committed, and what each one did
 *
 * **The edit strip is gone, and so is the pin it owned.** Both showed the
 * command log — every keystroke as a point, and a comparison against any one of
 * them. That is a third subject, and not one git has: what is worth comparing
 * is a commit or the working tree, never an individual edit. The commands
 * survive as the undo and redo mechanism (invariant 8); they stopped being a
 * surface. `docs/MILESTONE-38.5.md`
 *
 * **A composition rather than a rewrite.** `WorkingTree` and `CommitLog` are
 * unchanged and still carry their own arguments; what stopped existing is the
 * tab strip between them. Each answers `null` on its own for a document with no
 * repository, so the guard here is about not drawing a rule between two
 * nothings.
 */
export function HistoryPanel() {
  const repository = useRepositoryBinding();
  if (!repository) return null;

  return (
    <div className="flex flex-col">
      <WorkingTree />

      {/* The seam between what is not committed and what is. A rule rather
          than a heading: the rows below carry an author and a sha, which says
          what they are without a word for it. */}
      <div className="border-t border-border" />

      <CommitLog />
    </div>
  );
}
