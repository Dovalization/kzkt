import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { describeOwnersFilled } from "kzkt/design/format/sdc";
import { toDesignText } from "kzkt/design/format/text";

import { toast } from "@/components/ui/toast";
import { writeFile } from "@/workspace/storage/working-tree";

import type { DesignDocument } from "kzkt/design/format/document";
import type { ParsedDocument } from "kzkt/design/format/text";

interface WorkingFile {
  workspaceId: string;
  repositoryId: string;
  designPath: string;
}

/** Whether this read converted a file of the old line (FORMAT §8.3). */
export const isConvertedFromOldLine = (parsed: ParsedDocument<DesignDocument>): boolean =>
  parsed.migratedFromSchemaLine?.startsWith("sdc/") === true;

/**
 * An old-line file, written back to the working tree in the current format at once.
 *
 * The app saves only when the document changes, so a design that is opened and not edited would
 * otherwise stay on the old line. The file shows as a change, and the person commits it: KZKT makes
 * no commit for them. The toast names each group that the conversion gave owners, so the person can
 * check them before the commit.
 */
export const writeConvertedFile = async (
  file: WorkingFile,
  parsed: ParsedDocument<DesignDocument>,
): Promise<void> => {
  if (!isConvertedFromOldLine(parsed)) return;

  const design = fromDesignDocument(parsed.document);
  const text = toDesignText(toDesignDocument(design, toWorkload(parsed.document)));
  await writeFile(file.workspaceId, file.repositoryId, file.designPath, text);

  const notes = parsed.notes.map(describeOwnersFilled);
  toast.add({
    title: `Converted from ${parsed.migratedFromSchemaLine ?? ""}`,
    description: ["Commit the file to keep it in the current format.", ...notes].join(" "),
  });
};
