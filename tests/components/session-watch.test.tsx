import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openHomeAfterSignOut } from "@/components/auth/open-home-after-sign-out";
import { SessionWatch } from "@/components/auth/session-watch";
import { announceSignOut } from "@/workspace/storage/sign-out";
import { announceIfUnauthorized } from "@/workspace/storage/unauthorized";

vi.mock("@/components/auth/open-home-after-sign-out", () => ({ openHomeAfterSignOut: vi.fn() }));
vi.mock("@/workspace/storage/sign-out", () => ({
  announceSignOut: vi.fn(),
  subscribeToSignOut: () => () => undefined,
}));

const SIGNED_IN = { user: { name: "Ada" }, expires: "2027-01-01T00:00:00.000Z" };

const answerSession = (answer: unknown) => {
  const fetchSession = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(answer)));
  vi.stubGlobal("fetch", fetchSession);
  return fetchSession;
};

const showTab = () => {
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

/** Two turns of the event loop: the fetch, then its body. */
const waitForAnswer = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  vi.mocked(openHomeAfterSignOut).mockClear();
  vi.mocked(announceSignOut).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Mounts on a live session, then lets the session end: the mount asks once, and that is spent. */
const mountThenEndSession = async () => {
  const fetchSession = answerSession(SIGNED_IN);
  render(<SessionWatch workspaceId="ada" />);
  await waitForAnswer();
  fetchSession.mockImplementation(() => Promise.resolve(Response.json(null)));
  return fetchSession;
};

describe("a tab whose session ended without the account menu", () => {
  it("asks once when it mounts, which is the read that may refresh a credential", async () => {
    const fetchSession = answerSession(null);
    render(<SessionWatch workspaceId="ada" />);

    await waitFor(() => {
      expect(openHomeAfterSignOut).toHaveBeenCalledTimes(1);
    });
    expect(fetchSession).toHaveBeenCalledTimes(1);
  });

  it("signs out and loads the start page afresh when it becomes visible", async () => {
    const fetchSession = await mountThenEndSession();

    showTab();

    await waitFor(() => {
      expect(openHomeAfterSignOut).toHaveBeenCalledTimes(1);
    });
    expect(announceSignOut).toHaveBeenCalledWith("ada");
    expect(fetchSession).toHaveBeenCalledWith("/api/auth/session", { cache: "no-store" });
  });

  it("asks again when a server answers 401, and signs out", async () => {
    await mountThenEndSession();

    announceIfUnauthorized(401);

    await waitFor(() => {
      expect(openHomeAfterSignOut).toHaveBeenCalledTimes(1);
    });
  });
});

describe("a tab whose session is still there", () => {
  it("stays where it is when it becomes visible", async () => {
    answerSession(SIGNED_IN);
    render(<SessionWatch workspaceId="ada" />);

    showTab();
    await waitForAnswer();

    expect(openHomeAfterSignOut).not.toHaveBeenCalled();
    expect(announceSignOut).not.toHaveBeenCalled();
  });

  it("does not ask on any failure other than a 401", async () => {
    const fetchSession = await mountThenEndSession();

    announceIfUnauthorized(404);
    await waitForAnswer();

    expect(fetchSession).toHaveBeenCalledTimes(1);
    expect(openHomeAfterSignOut).not.toHaveBeenCalled();
  });

  it("stays where it is when the question itself fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(() => Promise.reject(new TypeError("offline"))),
    );
    render(<SessionWatch workspaceId="ada" />);

    showTab();
    await waitForAnswer();

    expect(openHomeAfterSignOut).not.toHaveBeenCalled();
  });
});
