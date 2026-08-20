import { Badge } from "@/components/ui/badge";
import { foreignWriter, isNoteworthy } from "@/git-provider/provenance";

import type { Provenance } from "@/git-provider/provenance";

/**
 * What this file says about itself, when that is worth a reader's attention.
 *
 * `docs/MILESTONE-19.md` put `meta.writtenBy` in the format with nothing that
 * could read one, and this is the first phase holding a file it did not write.
 *
 * **Silent when there is nothing to say**, which is the common case by a very
 * long way: `docs/FORMAT.md` §5.2 forbids stamping `writtenBy` on an ordinary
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
  path: string;
  /** The commit this was read at. Absent when the ref would not resolve. */
  commit: string | undefined;
}

export function ProvenanceNote({ provenance, path, commit }: ProvenanceNoteProps) {
  const writer = foreignWriter(provenance.writtenBy);

  /*
   * Seven characters, which is git's own abbreviation and is what a person
   * recognises from a log. The full forty is unreadable in a header and says
   * nothing more to a reader who is going to compare it by eye.
   */
  const shortCommit = commit?.slice(0, 7);

  const where = (
    <span className="flex items-center gap-2">
      <span className="font-mono text-sm text-muted-foreground-subtle">{path}</span>
      {shortCommit && (
        <span className="font-mono text-sm text-muted-foreground-subtle">@{shortCommit}</span>
      )}
    </span>
  );

  if (!isNoteworthy(provenance)) return where;

  return (
    <span className="flex items-center gap-2">
      {where}
      {writer && <Badge variant="outline">Written by {writer}</Badge>}
      {provenance.migratedFrom !== undefined && (
        <Badge variant="outline">Migrated from v{provenance.migratedFrom}</Badge>
      )}
    </span>
  );
}
