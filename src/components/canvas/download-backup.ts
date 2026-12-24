import { saveAsFile } from "@/components/designs/save-as-file";
import { toast } from "@/components/ui/toast";
import { showFailure } from "@/components/workspace/show-failure";

import { buildDesignFile } from "./design-file";
import { COMMIT_ACTION } from "./git-panel-request";
import { readRepositoryError } from "./repository-origin";

import type { BoundRepository } from "./design-provider";
import type { DesignStore } from "@/design/store";

/** The repository as one bundle file, which is the copy that outlives this browser's storage. */
export const downloadBackup = (repository: BoundRepository, store: DesignStore): void => {
  const { branch } = repository.snapshot;
  const exportDesign = {
    children: "Export design file",
    onClick: () => {
      const { design, workload } = store.getState();
      const fileName = repository.home.designPath.split("/").at(-1) ?? "design.yaml";
      saveAsFile(buildDesignFile(design, workload), fileName);
    },
  };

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
        steps: { "export-design": exportDesign },
      });
    });
};
