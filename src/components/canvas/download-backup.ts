import { saveAsFile } from "@/components/designs/save-as-file";
import { toast } from "@/components/ui/toast";

import type { BoundRepository } from "./design-provider";

/** The repository as one bundle file, which is the copy that outlives this browser's storage. */
export const downloadBackup = (repository: BoundRepository): void => {
  const { branch } = repository.snapshot;

  void repository.bundle().then((bytes) => {
    if (bytes === undefined) {
      toast.add({ title: "Nothing to back up yet", description: "Commit something first." });
      return;
    }

    saveAsFile(bytes as BlobPart, `${branch}.bundle`);
  });
};
