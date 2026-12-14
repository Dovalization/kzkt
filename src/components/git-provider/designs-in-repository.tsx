import { sceneHref } from "@/app/scenes";
import { DesignIcon } from "@/components/ui/icons";
import { List, ListRow, RowSecondary, RowTitle } from "@/components/ui/list-row";

import type { RepositoryScan } from "@/git-provider/design-scan";
import type { Repository } from "@/git-provider/repository";

interface DesignsInRepositoryProps {
  scan: RepositoryScan;
  repository: Repository;
}

export function DesignsInRepository({ scan, repository }: DesignsInRepositoryProps) {
  if (scan.designs.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        No designs here. KZKT looks for a <code>.design.yaml</code> file that says{" "}
        <code>schema: kzkt/design@1</code> — anywhere in the tree, at any depth.
        {!scan.complete && " This repository is large enough that the listing was cut short."}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <List>
        {scan.designs.map((design) =>
          design.broken ? (
            // Not a link, because there is nothing to open. The path is the
            // whole point of the row: it is what somebody needs to go fix.
            <ListRow
              key={design.designPath}
              icon={<DesignIcon aria-hidden className="size-4" />}
              title={<span className="font-mono text-sm">{design.designPath}</span>}
              secondary={
                <span className="text-sm leading-snug text-destructive">
                  Claims to be a KZKT design and does not parse.
                </span>
              }
            />
          ) : (
            <ListRow
              key={design.designPath}
              href={sceneHref.repositoryDesign(
                repository.host,
                repository.projectPath,
                design.designName,
              )}
              icon={<DesignIcon aria-hidden className="size-4" />}
              title={<RowTitle>{design.title}</RowTitle>}
              secondary={<RowSecondary>{design.designName}</RowSecondary>}
            />
          ),
        )}
      </List>

      {!scan.complete && (
        <p className="text-sm leading-snug text-muted-foreground">
          This repository is large enough that the Git provider stopped listing it. These are the
          designs found — there may be more.
        </p>
      )}
    </div>
  );
}
