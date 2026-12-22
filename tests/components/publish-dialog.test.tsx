import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PublishDialog } from "@/components/workspace/publish-dialog";
import { fail, succeed, unauthorized } from "@/shared/utils/result";

import type { PublishTargets } from "@/app/designs/actions";
import type { Result } from "@/shared/utils/result";

/** Each reason that a design cannot be published now, and the link that clears it. */

const fetchPublishTargets = vi.fn<() => Promise<Result<PublishTargets>>>();
vi.mock("@/app/designs/actions", () => ({ fetchPublishTargets: () => fetchPublishTargets() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/local/public/checkout",
  useRouter: () => ({ push: vi.fn() }),
}));

const openWith = async (answer: Result<PublishTargets>) => {
  fetchPublishTargets.mockResolvedValue(answer);
  const user = userEvent.setup();
  render(<PublishDialog workspaceId="store" repositoryId="local-1" design="checkout" />);
  await user.click(screen.getByRole("button", { name: "Publish to a repository" }));
  return within(await screen.findByRole("dialog"));
};

beforeEach(() => {
  fetchPublishTargets.mockReset();
});

const GITHUB = { gitProvider: "github", host: "github.com" } as const;
const INSTALL_URL = "https://github.com/apps/kzkt/installations/new";

describe("publishing with nowhere to go yet", () => {
  it.each<[string, Result<PublishTargets>, string, string, string]>([
    [
      "nobody is signed in",
      unauthorized(),
      "Sign in to publish this design. It stays in this browser.",
      "Sign in",
      "/sign-in?callbackUrl=%2Fdesigns%2Flocal%2Fpublic%2Fcheckout",
    ],
    [
      "nothing is connected",
      succeed({ kind: "unconnected", connectable: ["github"] }),
      "Connect a Git provider to publish this design. It stays in this browser until then.",
      "Connect GitHub",
      "/connect/github",
    ],
    [
      "the connection is refused",
      succeed({ kind: "unauthorized", refused: [GITHUB] }),
      "GitHub refused this connection, so KZKT cannot list your repositories. Reconnect to use it again. Your design stays in this browser.",
      "Reconnect GitHub",
      "/connect/github?host=github.com",
    ],
    [
      "no repository is chosen",
      succeed({
        kind: "listed",
        targets: [],
        repositoryChoices: [{ ...GITHUB, url: INSTALL_URL }],
      }),
      "KZKT has no repository to write to yet. Choose which ones it may use on GitHub.",
      "Choose repositories",
      INSTALL_URL,
    ],
  ])("says what to do where %s", async (_case, answer, text, label, href) => {
    const dialog = await openWith(answer);

    expect(await dialog.findByText(text)).toBeDefined();
    expect(dialog.getByRole("link", { name: label }).getAttribute("href")).toBe(href);
  });

  it("gives any other failure in its own words, and no link", async () => {
    const dialog = await openWith(fail("The server is busy.", 503));

    expect(await dialog.findByText("The server is busy.")).toBeDefined();
    expect(dialog.queryByRole("link")).toBeNull();
  });
});
