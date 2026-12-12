import { sceneHref } from "@/app/scenes";
import { DesignIcon } from "@/components/ui/icons";
import { List, ListRow, RowSecondary, RowTitle } from "@/components/ui/list-row";

import type { RepositoryScan } from "@/git-provider/design-scan";
import type { Repository } from "@/git-provider/repository";

/**
 * The designs found in a repository, and the two things a list has to be honest
 * about.
 *
 * **Truncation is not an error and must not read as one.** The designs found
 * are real designs; what a truncated tree means is that the list is a FLOOR
 * rather than a count. Rendering it as a failure would tell somebody their
 * repository is broken when the provider simply stopped walking.
 *
 * **A broken design is not a missing one.** A file that claims to be ours —
 * `discover.ts` decides that by the `schema:` line — and then does not parse is
 * listed, and says so. Somebody else's `*.design.yaml` is not listed at all,
 * silently, because it was never ours to have an opinion about. Those two
 * outcomes staying separate is the property `discover.ts` was built for.
 */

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
