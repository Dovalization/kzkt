import { buttonVariants } from "@/components/ui/button";
import {
  buildNewRepositoryUrl,
  TEMPLATE_FOLDER_URL,
  TEMPLATE_WORKFLOW_URL,
} from "@/git-provider/template";
import { cn } from "@/shared/utils/cn";

interface TemplateOfferProps {
  gitProvider: string;
  host: string;
}

const inlineLinkClassName = "text-foreground underline underline-offset-4";

export function TemplateOffer({ gitProvider, host }: TemplateOfferProps) {
  if (gitProvider !== "github") return null;

  const newRepositoryUrl = buildNewRepositoryUrl(host);

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">No designs repository yet?</h2>
      <p className="text-sm leading-snug text-muted-foreground">
        Create one on GitHub, then install KZKT on it to open it here.
      </p>
      <p className="text-sm leading-snug text-muted-foreground">
        To check each pull request, copy{" "}
        <a
          href={TEMPLATE_WORKFLOW_URL}
          target="_blank"
          rel="noreferrer"
          className={inlineLinkClassName}
        >
          the <code>kzkt check</code> workflow
        </a>{" "}
        into <code>.github/workflows/</code>. It needs a design to check, and{" "}
        <a
          href={TEMPLATE_FOLDER_URL}
          target="_blank"
          rel="noreferrer"
          className={inlineLinkClassName}
        >
          the KZKT template
        </a>{" "}
        has an example.
      </p>
      <div>
        {/* A plain anchor: this leaves the app, and prefetching somebody's
            provider is not a thing to do quietly. */}
        <a
          href={newRepositoryUrl}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          Create a designs repository
        </a>
      </div>
    </div>
  );
}
