import { Badge } from "@/components/ui/badge";
import { getForeignWriter, isNoteworthy } from "@/git-provider/provenance";

import type { Provenance } from "@/git-provider/provenance";

/**
 * What this file says about itself, when that is worth a user's attention.
 *
 * Phase 19 put `meta.writtenBy` in the format with nothing that
 * could read one, and this is the first phase holding a file it did not write.
 *
 * **Silent when there is nothing to say**, which is the common case by a very
 * long way: FORMAT §5.2 forbids stamping `writtenBy` on an ordinary
 * write, precisely so a repository is not dirtied on every upgrade. So its
 * absence is normal and means nothing, and a badge that appeared on every
 * design would be a badge nobody reads.
 *
 * Two facts, kept apart, because they raise different questions. Another tool
 * having migrated the file asks whether that tool agrees with the format spec.
 * This build having migrated it asks whether the repository is holding an old
 * schema that its CI has not caught up with.
 */

interface ProvenanceNoteProps {
  provenance: Provenance;
}

/**
 * **Neither the file's PATH nor its COMMIT is here any more**, and they left
 * for different reasons. The path named the one thing on screen that was never
 * in question — you opened this design, so you know which one it is. The commit
 * is still shown, by `CommitItem`, because only the client knows which BRANCH
 * you are on: this component is server-rendered for the default branch, so its
 * sha sat beside a branch name it was not about.
 *
 * What is left is the half the client cannot know, which is why this is still
 * server-rendered at all.
 */
export function ProvenanceNote({ provenance }: ProvenanceNoteProps) {
  if (!isNoteworthy(provenance)) return null;

  const writer = getForeignWriter(provenance.writtenBy);

  return (
    <span className="flex items-center gap-2">
      {writer && <Badge variant="outline">Written by {writer}</Badge>}
      {provenance.migratedFromSchemaVersion !== undefined && (
        <Badge variant="outline">Migrated from v{provenance.migratedFromSchemaVersion}</Badge>
      )}
    </span>
  );
}
