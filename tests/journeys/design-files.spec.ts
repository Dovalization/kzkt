import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";

import {
  DESIGN_FILES,
  emptyWorkspace,
  newDesign,
  openSharedPage,
  seedDesign,
  suiteState,
  waitForBoard,
} from "./workspace";

import type { OpenedDesign } from "./workspace";
import type { Page } from "@playwright/test";

interface DesignFile {
  nodes: Record<string, unknown>;
  workload: { rps: number; requestClasses: Record<string, { traffic: { share: number } }> };
}

const parseDesignFile = (text: string): DesignFile => parse(text) as DesignFile;

/** The text in the export dialog, once the dialog has read the file. */
const exportedDesignFile = async (page: Page): Promise<DesignFile> => {
  const designFileText = page.getByRole("textbox", { name: "Design file" });
  await expect(designFileText).not.toHaveValue("");
  return parseDesignFile(await designFileText.inputValue());
};

/**
 * A design file into the app and out of it again.
 *
 * The three tests share one seeded design, so they run in order in one worker, and the suite empties
 * the workspace when it ends.
 */
test.describe("a design file", () => {
  test.describe.configure({ mode: "default" });

  const source = parseDesignFile(readFileSync(DESIGN_FILES.checkoutSync, "utf8"));
  const suite = suiteState<{ page: Page; seeded: OpenedDesign }>();

  test.beforeAll(async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    const seeded = await seedDesign(page, DESIGN_FILES.checkoutSync);
    suite.set({ page, seeded });
  });

  test.afterAll(async () => {
    const { page } = suite.get();
    await emptyWorkspace(page);
    await page.context().close();
  });

  test("opens with the workload that the file carries", async () => {
    const { page, seeded } = suite.get();
    await page.goto(seeded.address);
    await waitForBoard(page);

    const workload = await page.evaluate(() => window.designStore?.getState().workload);
    const shares = Object.fromEntries(
      (workload?.requestClasses ?? []).map((segment) => [
        segment.id,
        "share" in segment.traffic ? segment.traffic.share : undefined,
      ]),
    );

    expect(workload?.rps).toBe(source.workload.rps);
    expect(shares).toEqual({ checkout: 0.3, status: 0.7 });
  });

  test("the board exports the file that it opened", async () => {
    const { page, seeded } = suite.get();
    await page.goto(seeded.address);
    await waitForBoard(page);

    await page.getByRole("button", { name: /— main$/ }).click();
    await page.getByRole("button", { name: "Export design file" }).click();
    const exported = await exportedDesignFile(page);

    expect(Object.keys(exported.nodes)).toEqual(Object.keys(source.nodes));
    expect(exported.workload).toEqual(source.workload);
  });

  test("the designs page says where a design lives", async () => {
    const { page } = suite.get();
    await page.goto("/designs");

    await expect(
      page.getByText("Designs live in this browser or in a remote git repository."),
    ).toBeVisible();
  });

  test("the designs list exports the same file", async () => {
    const { page, seeded } = suite.get();
    await page.goto("/designs");

    await page.getByRole("button", { name: `Export ${seeded.name}` }).click();
    const exported = await exportedDesignFile(page);

    expect(Object.keys(exported.nodes)).toEqual(Object.keys(source.nodes));
    expect(exported.workload).toEqual(source.workload);
  });

  test("keeps the design encrypted in this browser's storage", async () => {
    const { page, seeded } = suite.get();
    await page.goto(seeded.address);
    await waitForBoard(page);
    const nodeNames = Object.keys(source.nodes);

    const stored = await page.evaluate(async () => {
      const readValues = (name: string) =>
        new Promise<string[]>((resolve, reject) => {
          const opening = indexedDB.open(name);
          opening.onerror = () => {
            reject(new Error(`Could not open ${name}`));
          };
          opening.onsuccess = () => {
            const database = opening.result;
            const reading = database
              .transaction(`${name}_files`)
              .objectStore(`${name}_files`)
              .getAll();
            reading.onsuccess = () => {
              const files = reading.result.filter((value) => value instanceof Uint8Array);
              resolve(files.map((file) => new TextDecoder().decode(file)));
              database.close();
            };
          };
        });
      const names = (await indexedDB.databases()).map((database) => database.name ?? "");
      const accountStores = names.filter((name) => name.startsWith("kzkt-workspace-"));
      return (await Promise.all(accountStores.map(readValues))).flat();
    });

    expect(stored.length).toBeGreaterThan(0);
    for (const file of stored) {
      expect(file.startsWith("\0KZKTE")).toBe(true);
      for (const nodeName of nodeNames) expect(file).not.toContain(nodeName);
    }
  });
});

/** The replica count of the Payments node, as the board holds it. */
const paymentsReplicas = (page: Page): Promise<number | undefined> =>
  page.evaluate(
    () =>
      window.designStore?.getState().design.nodes.find((node) => node.label === "Payments")
        ?.replicas,
  );

/**
 * A84: LightningFS saves its file index 500 ms after the last write. A page that went before then
 * lost the index, and every file written since the last save with it. A file that already existed
 * keeps its place in the index, so an edit survives. A commit writes new files, its objects, and
 * those are the ones that go: the branch then points at a commit the repository does not hold.
 *
 * The page leaves for a blank page, not through a reload. A reload keeps the old page alive until
 * the new one arrives, and the dev server takes longer than 500 ms to answer, so a reload here
 * never hit the window. A blank page ends the old one at once, the way a closed tab does.
 */
test.describe("a page that leaves at once after a commit", () => {
  test("opens the design with the commit next time", async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    try {
      const seeded = await seedDesign(page, DESIGN_FILES.checkoutSync);
      const before = await paymentsReplicas(page);
      await page.evaluate(() => {
        const store = window.designStore;
        const payments = store?.getState().design.nodes.find((node) => node.label === "Payments");
        if (!store || !payments) throw new Error("No node is labelled Payments");
        store
          .getState()
          .dispatch(
            { op: "setReplicas", nodeId: payments.id, replicas: payments.replicas + 2 },
            "scale",
          );
      });
      await page.getByRole("button", { name: /^Uncommitted — main$/ }).click();
      await page.getByRole("textbox", { name: "Commit message" }).fill("Two more Payments");
      await page.getByRole("button", { name: "Commit on main" }).click();
      await expect(
        page.getByRole("button", { name: /^Only in this browser — main$/ }),
      ).toBeVisible();
      await page.goto("about:blank");
      await page.goto(seeded.address);
      await waitForBoard(page);

      expect(new URL(page.url()).pathname).toBe(seeded.address);
      await expect(page.getByText("Branch not found")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /^Only in this browser — main$/ }),
      ).toBeVisible();
      expect(await paymentsReplicas(page)).toBe((before ?? 0) + 2);
    } finally {
      await emptyWorkspace(page);
      await page.context().close();
    }
  });
});

/**
 * Turns this account's store back into one kept before ADR-047: each file's content plain, and no
 * seal. The page decrypts with its own key, so the test knows the file format and nothing else.
 */
const makeStorePlain = (page: Page): Promise<number> =>
  page.evaluate(async () => {
    const answer = (await (await fetch("/api/workspace-key")).json()) as {
      workspaceId: string;
      key: string;
    };
    const keyBytes = Uint8Array.from(
      atob(answer.key.replaceAll("-", "+").replaceAll("_", "/")),
      (character) => character.charCodeAt(0),
    );
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
    const name = `kzkt-workspace-${answer.workspaceId}`;
    const database = await new Promise<IDBDatabase>((resolve) => {
      const opening = indexedDB.open(name);
      opening.onsuccess = () => {
        resolve(opening.result);
      };
    });
    const entries = await new Promise<{ keys: IDBValidKey[]; values: unknown[] }>((resolve) => {
      const files = database.transaction(`${name}_files`).objectStore(`${name}_files`);
      const keys = files.getAllKeys();
      const values = files.getAll();
      values.onsuccess = () => {
        resolve({ keys: keys.result, values: values.result });
      };
    });

    const plainFiles = await Promise.all(
      entries.values.map(async (value, index) => {
        if (!(value instanceof Uint8Array) || value[0] !== 0 || value[1] !== 0x4b) return undefined;
        const stored = new Uint8Array(value);
        const content = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: stored.slice(8, 20), additionalData: stored.slice(0, 8) },
          key,
          stored.slice(20),
        );
        return { key: entries.keys[index], content: new Uint8Array(content) };
      }),
    );
    const writing = database.transaction(`${name}_files`, "readwrite");
    const files = writing.objectStore(`${name}_files`);
    const written = plainFiles.filter((file) => file !== undefined);
    for (const file of written) files.put(file.content, file.key);
    files.delete("!kzkt-sealed");
    await new Promise((resolve) => {
      writing.oncomplete = resolve;
    });
    database.close();
    return written.length;
  });

test.describe("local designs kept before they were encrypted", () => {
  test("are backed up as a tar archive, then encrypted, and still open", async ({ page }) => {
    await emptyWorkspace(page);
    const opened = await newDesign(page, "Kept before");
    expect(await makeStorePlain(page)).toBeGreaterThan(0);

    // A new page, so that no page holds the seal in memory.
    const designs = await page.context().newPage();
    await designs.goto("/designs");
    const offer = designs.getByRole("button", { name: "Download a backup and encrypt" });
    const downloading = designs.waitForEvent("download");
    await offer.click();
    const download = await downloading;

    const folder = mkdtempSync(join(tmpdir(), "kzkt-journey-backup-"));
    await download.saveAs(join(folder, "backup.tar"));
    execFileSync("tar", ["-xf", "backup.tar"], { cwd: folder });
    const designFile = readdirSync(folder, { recursive: true, encoding: "utf8" }).find((path) =>
      path.endsWith(`/${opened.name}.design.yaml`),
    );
    expect(designFile).toBeDefined();
    expect(readFileSync(join(folder, designFile ?? ""), "utf8")).toContain("Kept before");

    // The section, not the button: the button is renamed while the encryption still runs.
    await expect(designs.getByRole("heading", { name: "Encrypt your local designs" })).toBeHidden();
    await designs.reload();
    await expect(designs.getByRole("link", { name: "Kept before" })).toBeVisible();
    await expect(offer).toBeHidden();
    await designs.goto(opened.address);
    await waitForBoard(designs);
    await emptyWorkspace(designs);
  });
});

test.describe("a sign-out in another tab", () => {
  test("sends each tab of the account to the start page, and keeps what was typed there", async ({
    page,
  }) => {
    await emptyWorkspace(page);
    const opened = await newDesign(page, "Open elsewhere");
    await page.evaluate(() => {
      const node = window.designStore?.getState().design.nodes[0];
      if (!node) throw new Error("The design has no node");
      window.interactionStore
        ?.getState()
        .setSelection({ nodes: new Set([node.id]), edges: new Set(), groups: new Set() });
    });
    // The field still has the focus, so nothing has written its text yet.
    await page.getByRole("textbox", { name: "Notes" }).fill("half a sentence");
    const connections = await page.context().newPage();
    await connections.goto("/connections");

    const menu = await page.context().newPage();
    await menu.goto("/designs");
    await menu.getByRole("button", { name: /^Account:/ }).click();
    await menu.getByRole("menuitem", { name: "Sign out" }).click();

    for (const tab of [page, connections]) {
      await tab.waitForURL((url) => url.pathname === "/");
      await expect(tab.getByRole("button", { name: /^Account:/ })).toBeHidden();
      await expect(tab.getByText("Sign in with GitHub")).toBeVisible();
    }

    await page.goto("/sign-in");
    await page.getByLabel("Sign in as this email address").fill("journeys@example.test");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
    await page.goto(opened.address);
    await waitForBoard(page);
    const notes = () =>
      page.evaluate(() => window.designStore?.getState().design.nodes.map((node) => node.notes));
    await expect.poll(notes).toEqual(["half a sentence"]);
    // An app page that is still open can hold a database, and the delete would wait on it.
    await menu.close();
    await connections.close();
    await emptyWorkspace(page);
  });

  /**
   * Auth.js writes the session cookie on each answer. So an answer that the server gave just before
   * a sign-out, and that arrives just after it, puts the cookie back.
   */
  test("ends the session, also where an answer from before it arrives after it", async ({
    page,
  }) => {
    await emptyWorkspace(page);
    const opened = await newDesign(page, "Signed out");
    const menu = await page.context().newPage();
    const signedOut = menu.waitForResponse(
      (answer) => answer.request().method() === "POST" && answer.url().endsWith("/designs"),
    );
    const late = { hasArrived: false };
    await menu.route("**/api/workspace-key", async (route) => {
      const answer = await route.fetch();
      await signedOut;
      await route.fulfill({ response: answer });
      late.hasArrived = true;
    });
    // The start page waits, so that the late answer arrives while the old page is still there.
    await menu.route(
      (url) => url.pathname === "/",
      async (route) => {
        await expect.poll(() => late.hasArrived).toBe(true);
        await route.continue();
      },
    );

    await menu.goto("/designs");
    await menu.getByRole("button", { name: /^Account:/ }).click();
    await menu.getByRole("menuitem", { name: "Sign out" }).click();
    await menu.waitForURL((url) => url.pathname === "/");
    expect(late.hasArrived).toBe(true);

    await menu.goto(opened.address);
    await expect(menu.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
    await menu.goto("/");
    await expect(menu.getByText("Sign in with GitHub")).toBeVisible();
    await menu.close();
    await emptyWorkspace(page);
  });
});
