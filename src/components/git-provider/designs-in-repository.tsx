import { sceneHref } from "@/app/scenes";
import { DesignMarks } from "@/components/git-provider/design-marks";
import { DesignIcon } from "@/components/ui/icons";
import { List, ListRow, RowSecondary, RowTitle } from "@/components/ui/list-row";

import type { RepositoryScan } from "@/git-provider/design-scan";
import type { Repository } from "@/git-provider/repository";
import type { DesignStanding } from "@/workspace/storage/listed-designs";

interface DesignsInRepositoryProps {
  scan: RepositoryScan;
  repository: Repository;
  /** By the path of the file. A design that is not in it is as the provider has it. */
  standings?: ReadonlyMap<string, DesignStanding>;
}

const NO_STANDINGS: ReadonlyMap<string, DesignStanding> = new Map();

export function DesignsInRepository({
  scan,
  repository,
  standings = NO_STANDINGS,
}: DesignsInRepositoryProps) {
  if (scan.designs.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
        No designs here. KZKT looks for a <code>.design.yaml</code> file that says{" "}
        <code>schema: kzkt/design@1</code> — anywhere in the tree, at any depth.
        {!scan.complete && " This repository is large enough that the listing was cut short."}
      </p>
    );
  }

  const rows = scan.designs.map((design) => {
    const standing = standings.get(design.designPath);
    const { host, projectPath } = repository;
    const address = sceneHref.repositoryDesign(host, projectPath, design.designName);
    const openOn = standing?.openOn;
    const href = openOn === undefined ? address : `${address}?branch=${encodeURIComponent(openOn)}`;
    return { design, href, marks: standing && <DesignMarks standing={standing} /> };
  });

  return (
    <div className="flex flex-col gap-2">
      <List>
        {rows.map(({ design, href, marks }) =>
          design.broken ? (
            // Not a link, because there is nothing to open. The path is the
            // whole point of the row: it is what somebody needs to go fix.
            <ListRow
              key={design.designPath}
              icon={<DesignIcon aria-hidden className="size-4" />}
              title={<span className="font-mono text-sm">{design.designPath}</span>}
              meta={marks}
              secondary={
                <span className="text-sm leading-snug text-destructive">
                  Claims to be a KZKT design and does not parse.
                </span>
              }
            />
          ) : (
            <ListRow
              key={design.designPath}
              href={href}
              icon={<DesignIcon aria-hidden className="size-4" />}
              title={<RowTitle>{design.title}</RowTitle>}
              secondary={<RowSecondary>{design.designName}</RowSecondary>}
              meta={marks}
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
