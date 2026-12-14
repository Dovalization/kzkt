import { Badge } from "@/components/ui/badge";
import { getForeignWriter, isNoteworthy } from "@/git-provider/provenance";

import type { Provenance } from "@/git-provider/provenance";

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
