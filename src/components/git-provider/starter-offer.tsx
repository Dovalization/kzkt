import { buttonVariants } from "@/components/ui/button";
import { DEFAULT_GIT_PROVIDER_HOST } from "@/git-provider/identity";
import { buildNewRepositoryUrl } from "@/git-provider/starter";
import { cn } from "@/shared/utils/cn";

/**
 * Where a first designs repository comes from.
 *
 * **Extracted at the second use rather than copied**, which is the exception the
 * rule of three allows for: this is four sentences of prose and a URL built from
 * `env`, and two copies of a paragraph drift. One of them would end up describing
 * a workflow the starter no longer ships.
 *
 * **Offered for the hosted service only.** A self-hosted Enterprise Server
 * cannot see a template that lives on github.com, so the link would open a form
 * that silently drops the template and hands back an empty repository — worse
 * than no link, because it looks like it worked. Nothing renders for any other
 * host, which is why the condition lives here rather than at each call site.
 *
 * No `server-only` marker and no `env`: `buildNewRepositoryUrl` builds a query string
 * from constants, so this renders anywhere. It was worth checking rather than
 * assuming — the host page computed the URL beside code that does read `env`.
 */

interface StarterOfferProps {
  gitProvider: string;
  host: string;
}

export function StarterOffer({ gitProvider, host }: StarterOfferProps) {
  const starter =
    gitProvider === "github" && host === DEFAULT_GIT_PROVIDER_HOST.github
      ? buildNewRepositoryUrl(host, true)
      : undefined;

  if (!starter) return null;

  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-base">No designs repository yet?</h2>
      <p className="text-sm leading-snug text-muted-foreground">
        Create one from the KZKT starter — it arrives with a <code>kzkt check</code> workflow
        already wired, so the first pull request against it is gated. Then install KZKT on it to
        open it here.
      </p>
      <div>
        {/* A plain anchor: this leaves the app, and prefetching somebody's
            provider is not a thing to do quietly. */}
        <a href={starter} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
          Create a designs repository
        </a>
      </div>
    </div>
  );
}
