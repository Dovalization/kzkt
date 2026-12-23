import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { PublishDialog } from "@/components/workspace/publish-dialog";
import { fail, succeed, unauthorized } from "@/shared/utils/result";

import type { PublishTarget, PublishTargets } from "@/app/designs/actions";
import type { Result } from "@/shared/utils/result";

/** Each reason that a design cannot be published now, and the link that clears it. */

const fetchPublishTargets = vi.fn<() => Promise<Result<PublishTargets>>>();
vi.mock("@/app/designs/actions", () => ({ fetchPublishTargets: () => fetchPublishTargets() }));
const publishTo = vi.hoisted(() => vi.fn());
vi.mock("@/workspace/storage/workspace", () => ({ publishTo }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/local/public/checkout",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));

const open = async (answer: Result<PublishTargets>) => {
  fetchPublishTargets.mockResolvedValue(answer);
  const view = render(
    <PublishDialog workspaceId="store" repositoryId="local-1" design="checkout" />,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Publish to a repository" }));
  return view;
};

const openWith = async (answer: Result<PublishTargets>) => {
  await open(answer);
  return within(await screen.findByRole("dialog"));
};

const openWithTargets = (targets: PublishTarget[]) =>
  open(succeed({ kind: "listed", targets, choosable: [GITHUB] }));

beforeEach(() => {
  fetchPublishTargets.mockReset();
});

const GITHUB = { gitProvider: "github", host: "github.com" } as const;
const RETURN_TO = "returnTo=%2Fdesigns%2Flocal%2Fpublic%2Fcheckout";
const COMMITS = /Every commit here is sent, in order/;

describe("publishing with nowhere to go yet", () => {
  it("says that a deployment has no Git provider, and offers no step", async () => {
    const dialog = await openWith(succeed({ kind: "unconnected", connectable: [] }));

    expect(
      await dialog.findByText("This deployment has no Git provider. Designs stay in this browser."),
    ).toBeDefined();
    expect(dialog.queryByRole("link")).toBeNull();
  });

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
      succeed({ kind: "unconnected", connectable: [GITHUB] }),
      "Connect a Git provider to publish this design. It stays in this browser until then.",
      "Connect GitHub",
      `/connect/github?host=github.com&${RETURN_TO}`,
    ],
    [
      "the connection is refused",
      succeed({ kind: "unauthorized", refused: [GITHUB] }),
      "GitHub refused this connection, so KZKT cannot list your repositories. Reconnect to use it again. Your design stays in this browser.",
      "Reconnect GitHub",
      `/connect/github?host=github.com&${RETURN_TO}`,
    ],
    [
      "no repository is chosen",
      succeed({
        kind: "listed",
        targets: [],
        choosable: [GITHUB],
      }),
      "KZKT has no repository to write to yet. Choose which ones it may use on GitHub.",
      "Choose repositories",
      `/connect/github/repositories?host=github.com&${RETURN_TO}`,
    ],
  ])("says what to do where %s", async (_case, answer, text, label, href) => {
    const dialog = await openWith(answer);

    expect(await dialog.findByText(text)).toBeDefined();
    expect(dialog.getByRole("link", { name: label }).getAttribute("href")).toBe(href);
    // The sentence is what the dialog says of itself, and nothing competes with it.
    expect(screen.getByRole("dialog", { description: text })).toBeDefined();
    expect(dialog.queryByText(COMMITS)).toBeNull();
  });

  it("remembers that it was open, when a person leaves by one of its links", async () => {
    const dialog = await openWith(succeed({ kind: "unconnected", connectable: [GITHUB] }));
    const link = await dialog.findByRole("link", { name: "Connect GitHub" });
    link.addEventListener("click", (event) => {
      event.preventDefault();
    });

    await userEvent.setup().click(link);

    expect(sessionStorage.getItem("kzkt.publish-return")).toBe("/designs/local/public/checkout");
  });

  it("says what publishing sends only where there is a repository to pick", async () => {
    await openWithTargets([
      { ...GITHUB, projectPath: "acme/designs", defaultBranch: "main", isPrivate: true },
    ]);

    expect(await screen.findByRole("dialog", { description: COMMITS })).toBeDefined();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDefined();
  });

  it("gives any other failure in its own words, and no link", async () => {
    const dialog = await openWith(fail("The server is busy.", 503));

    expect(await dialog.findByText("The server is busy.")).toBeDefined();
    expect(dialog.queryByRole("link")).toBeNull();
  });
});

describe("what publishing says when it ends", () => {
  const DESIGNS = {
    ...GITHUB,
    projectPath: "acme/designs",
    defaultBranch: "main",
    isPrivate: true,
  };

  const publishAndReadToast = async (title: string) => {
    render(<Toaster />);
    await openWithTargets([DESIGNS]);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Publish" }));
    // An error's title stands twice: in its card, and in the alert that says it.
    const titles = await screen.findAllByText(title);
    const toast = titles
      .map((node) => node.closest<HTMLElement>("[data-slot=toast]"))
      .find(Boolean);
    if (!toast) throw new Error("the message should be in a toast");
    return { text: toast.textContent, icon: toast.querySelector("[data-slot=toast-icon] svg") };
  };

  it("is a success that says why the copy here stays, where another branch was not sent", async () => {
    publishTo.mockResolvedValue({ branch: "main", keptBranches: ["draft"] });
    const { text, icon } = await publishAndReadToast("Published main");

    expect(text).toContain(
      "The copy in this browser stays, because it has commits on draft that were not sent.",
    );
    expect(icon).toHaveClass("lucide-circle-check");
  });

  it("says why in the dialog, where the changes are not committed", async () => {
    publishTo.mockRejectedValue(new Error("Commit your changes first, then publish."));
    await openWithTargets([DESIGNS]);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Publish" }));
    const dialog = within(await screen.findByRole("dialog"));

    expect(await dialog.findByRole("alert")).toHaveTextContent(
      "That could not be published. Commit your changes first, then publish.",
    );
    // The repository is still listed, so it can be tried again.
    expect(dialog.getByRole("button", { name: "Publish" })).toBeEnabled();
  });
});
