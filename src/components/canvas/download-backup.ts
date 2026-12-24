import { saveAsFile } from "@/components/designs/save-as-file";
import { toast } from "@/components/ui/toast";
import { showFailure } from "@/components/workspace/show-failure";

import { COMMIT_ACTION } from "./git-panel-request";
import { readRepositoryError } from "./repository-origin";

import type { BoundRepository } from "./design-provider";

/** The repository as one bundle file, which is the copy that outlives this browser's storage. */
export const downloadBackup = (repository: BoundRepository): void => {
  const { branch } = repository.snapshot;

  void repository
    .bundle()
    .then((bytes) => {
      if (bytes === undefined) {
        toast.add({
          title: "Nothing to back up yet",
          description: "Commit something first.",
          type: "warning",
          ...(repository.snapshot.changes.length > 0 && { actionProps: COMMIT_ACTION }),
        });
        return;
      }

      saveAsFile(bytes as BlobPart, `${branch}.bundle`);
    })
    .catch((error: unknown) => {
      showFailure({
        title: "Could not make the backup",
        ...readRepositoryError(error, repository),
      });
    });
};
