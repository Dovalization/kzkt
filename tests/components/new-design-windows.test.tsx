import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readTakenNames } from "@/components/designs/taken-names";
import { NewDesignInRepository } from "@/components/git-provider/new-design-in-repository";
import { NewDesign } from "@/components/workspace/new-design";

import type { PublishTargets } from "@/app/designs/actions";
import type { Result } from "@/shared/utils/result";

const createDesignInRepository = vi.hoisted(() => vi.fn());
vi.mock("@/workspace/storage/new-design", () => ({ createDesignInRepository }));
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => "/designs",
  useSearchParams: () => new URLSearchParams(),
}));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const TARGET = { gitProvider: "github" as const, host: "github.com", projectPath: "acme/platform" };

/** Both windows that make a design in a repository, each as far as its "Create". */
const WINDOWS = {
  "New design in this repository": {
    draw: () => (
      <NewDesignInRepository workspaceId="w" author={AUTHOR} repository={TARGET} branch="main" />
    ),
    drawsName: false,
    chooseRepository: async () => {},
  },
  "New design": {
    draw: () => (
      <NewDesign
        store={{ workspaceId: "w", addressSegment: "public" }}
        author={AUTHOR}
        gitProviders={[{ gitProvider: "github", isConnected: true }]}
        storage={{ persist: async () => true, persisted: async () => true }}
        fetchTargets={async () => ({
          success: true as const,
          data: {
            kind: "listed" as const,
            targets: [{ ...TARGET, defaultBranch: "main", isPrivate: true }],
            choosable: [],
          },
        })}
      />
    ),
    drawsName: true,
    chooseRepository: async (user: UserEvent) => {
      await user.click(await screen.findByRole("radio", { name: /acme/ }));
    },
  },
};

/** Opens the window, names the design, and leaves the call that "Create" makes to the test. */
const open = async (designWindow: (typeof WINDOWS)[keyof typeof WINDOWS]) => {
  push.mockReset();
  createDesignInRepository.mockReset();
  const call: { end: (made: { design: string }) => void; fail: (reason: Error) => void } = {
    end: () => {},
    fail: () => {},
  };
  createDesignInRepository.mockImplementation(
    async () =>
      await new Promise<{ design: string }>((resolve, reject) => {
        call.end = resolve;
        call.fail = reject;
      }),
  );
  const user = userEvent.setup();
  const rendered = render(designWindow.draw());
  await user.click(screen.getByRole("button", { name: "New design" }));
  // A window that draws a name draws it first, and a person writes over it.
  if (designWindow.drawsName) {
    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "Title" })).not.toHaveValue("");
    });
  }
  await user.clear(screen.getByRole("textbox", { name: "Title" }));
  await user.type(screen.getByRole("textbox", { name: "Title" }), "Checkout");
  await designWindow.chooseRepository(user);

  const end = async (reason?: Error) => {
    await act(async () => {
      if (reason) call.fail(reason);
      else call.end({ design: "checkout" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  return { user, end, ...rendered };
};

const pressCreate = (user: UserEvent) => user.click(screen.getByRole("button", { name: "Create" }));

const silence = () =>
  Object.assign(new Error("The repository took too long to respond."), {
    name: "RepositorySilentError",
  });

const httpError = (statusCode: number, response: string) =>
  Object.assign(new Error(`HTTP Error: ${statusCode.toString()}`), {
    code: "HttpError",
    data: { statusCode, response, isFromGitProvider: true },
  });

describe.each(Object.entries(WINDOWS))("%s", (_name, designWindow) => {
  it("stays open while it creates, and its controls are off", async () => {
    const { user } = await open(designWindow);
    await pressCreate(user);

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(document.body);

    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByRole("button", { name: "Creating…" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveAttribute("readonly");
  });

  it("makes one design where Enter is pressed twice, and goes to it", async () => {
    const { user, end } = await open(designWindow);

    await user.type(screen.getByRole("textbox", { name: "Title" }), "{Enter}{Enter}");
    await end();

    expect(createDesignInRepository).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledOnce();
  });

  it("can be used again after a failure, with the title and the reason", async () => {
    const { user, end } = await open(designWindow);
    await pressCreate(user);

    await end(silence());

    const message = screen.getByRole("alert");
    expect(message).toHaveTextContent("Could not create the design");
    expect(message).toHaveTextContent("GitHub took too long to respond.");
    expect(message).toHaveTextContent("Check your connection, then try again.");
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Checkout");
    expect(screen.getByRole("button", { name: "Create" })).toBeEnabled();
    await pressCreate(user);
    // The message goes with the next try, so that the next one is read out again.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says what GitHub answered, and copies the whole of it", async () => {
    const { user, end } = await open(designWindow);
    await pressCreate(user);

    await end(
      httpError(503, "No server is currently available. See https://github.com/acme?token=abc"),
    );

    const message = screen.getByRole("alert");
    expect(message).toHaveTextContent("GitHub is not available.Wait a moment, then try again.");
    expect(message).toHaveTextContent("503 Service Unavailable");
    expect(message).not.toHaveTextContent("No server is currently available");
    await user.click(within(message).getByRole("button", { name: "Copy details" }));
    expect(within(message).getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain("Could not create the design\nGitHub is not available.");
    expect(copied).toContain(
      "503 Service Unavailable\nNo server is currently available. See [link]",
    );
    expect(copied).toContain("Code: repository-unavailable");
    expect(copied).not.toMatch(/token|acme/);
  });

  it.each([
    [401, "Bad credentials", "Reconnect GitHub", /^\/connect\/github\?/],
    [403, "Denied", "Add repositories", /^\/connect\/github\/repositories/],
  ])("offers the step that helps after a %i", async (status, body, name, address) => {
    const { user, end } = await open(designWindow);
    await pressCreate(user);

    await end(httpError(status, body));

    expect(screen.getByRole("link", { name }).getAttribute("href")).toMatch(address);
  });

  it("does not move a person who left the page meanwhile", async () => {
    const { user, end, unmount } = await open(designWindow);
    await pressCreate(user);

    unmount();
    await end();

    expect(push).not.toHaveBeenCalled();
  });
});

describe("the list of repositories in New design", () => {
  it("is asked for again after a question that got no answer", async () => {
    const user = userEvent.setup();
    const listed = {
      kind: "listed" as const,
      targets: [{ ...TARGET, defaultBranch: "main", isPrivate: true }],
      choosable: [],
    };
    const fetchTargets = vi
      .fn<() => Promise<Result<PublishTargets>>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ success: true, data: listed });
    render(
      <NewDesign
        store={{ workspaceId: "w", addressSegment: "public" }}
        author={AUTHOR}
        gitProviders={[{ gitProvider: "github", isConnected: true }]}
        storage={{ persist: async () => true, persisted: async () => true }}
        fetchTargets={fetchTargets}
      />,
    );

    await user.click(screen.getByRole("button", { name: "New design" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not list your repositoriesThere is no connection to the server.",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("radio", { name: /acme/ })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

/** The window of this browser alone, for a person who has an account or has none. */
const renderInBrowser = (addressSegment: "public" | "ada", entry: "button" | "address") => {
  const workspaceId = addressSegment === "public" ? "shared" : "account-ada";
  replace.mockReset();
  push.mockReset();
  render(
    <NewDesign
      store={{ workspaceId, addressSegment }}
      author={AUTHOR}
      gitProviders={[]}
      entry={entry}
      storage={{ persist: async () => true, persisted: async () => true }}
      fetchTargets={async () => ({
        success: true as const,
        data: { kind: "unavailable" as const },
      })}
    />,
  );
  return userEvent.setup();
};

const findTitle = async (): Promise<HTMLInputElement> => {
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Title" });
  await waitFor(() => {
    expect(field.value).not.toBe("");
  });
  return field;
};

describe("the window of a new design", () => {
  it("has a drawn title, and the dice draws another", async () => {
    const user = renderInBrowser("public", "button");
    await user.click(screen.getByRole("button", { name: "New design" }));
    const field = await findTitle();
    const first = field.value;

    await user.click(screen.getByRole("button", { name: "Regenerate name" }));

    await waitFor(() => {
      expect(field.value).not.toBe(first);
    });
  });

  it("takes what a person types in the place of the drawn title", async () => {
    const user = renderInBrowser("public", "button");
    await user.click(screen.getByRole("button", { name: "New design" }));
    const field = await findTitle();

    await user.keyboard("Checkout");

    expect(field.value).toBe("Checkout");
  });

  it("is open at its own address, and Cancel leaves for the start page with nothing made", async () => {
    const user = renderInBrowser("public", "address");
    await findTitle();

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(replace).toHaveBeenCalledWith("/home");
    expect(await readTakenNames("shared")).toEqual(new Set());
  });

  it("makes the design under the title on Create, and replaces its own address", async () => {
    const user = renderInBrowser("public", "address");
    const field = await findTitle();
    await user.clear(field);
    await user.type(field, "Payments Flow");

    await user.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/designs/local/public/payments-flow");
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps an account's design in its own store, unless the shared one is chosen", async () => {
    const user = renderInBrowser("ada", "button");
    await user.click(screen.getByRole("button", { name: "New design" }));
    const field = await findTitle();
    expect(screen.getByRole("radio", { name: /My local designs/ })).toBeChecked();
    await user.clear(field);
    await user.type(field, "For everybody");

    await user.click(screen.getByRole("radio", { name: /Shared in this browser/ }));
    await user.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith("/designs/local/public/for-everybody");
    });
  });
});
