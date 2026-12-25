import { expect, test as base } from "@playwright/test";

import type { BrowserContext, ConsoleMessage } from "@playwright/test";

/**
 * The `test` of each journey. A test fails when the app logs an error, or leaves one uncaught, and
 * the test does not name the line. The app takes a fallback for many faults, so the board still
 * works and the console line is all that is left of one.
 */

/** The warnings that the app writes itself. The others come from the browser and from libraries. */
const APP_WARNINGS = [/^rebase: /, /^\[board\] icon /];

/** The lines of this worker process that no test has read yet. */
const unreadLines: string[] = [];

const isGated = (message: ConsoleMessage): boolean =>
  message.type() === "error" ||
  (message.type() === "warning" && APP_WARNINGS.some((warning) => warning.test(message.text())));

/** For a context that a suite makes itself. The context of a test is watched already. */
export const watchConsole = (context: BrowserContext): void => {
  context.on("console", (message) => {
    if (!isGated(message)) return;
    unreadLines.push(`${message.type()}: ${message.text()} (${message.location().url})`);
  });
  context.on("weberror", (webError) => {
    unreadLines.push(`uncaught: ${String(webError.error())}`);
  });
};

interface NamedLine {
  line: RegExp;
  reason: string;
}

interface TestFixtures {
  /** Names a line that the test makes the app log. The test fails if the line does not come. */
  expectLine: (line: RegExp, reason: string) => void;
}

interface WorkerFixtures {
  linesAfterTheLastTest: undefined;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  expectLine: [
    async ({ context }, use, testInfo) => {
      const named: NamedLine[] = [];
      watchConsole(context);
      await use((line, reason) => {
        named.push({ line, reason });
      });

      const lines = unreadLines.splice(0);
      // A failure here would count as the failure that `test.fail` expects.
      if (testInfo.expectedStatus === "failed") return;
      const unnamed = lines.filter((text) => !named.some(({ line }) => line.test(text)));
      expect.soft(unnamed, "lines that the app logged and the test does not name").toEqual([]);

      // A test that stopped early did not reach the fault that makes its line.
      if (testInfo.status !== "passed") return;
      const absent = named
        .filter(({ line }) => !lines.some((text) => line.test(text)))
        .map(({ line, reason }) => `${String(line)}: ${reason}`);
      expect.soft(absent, "lines that the test names and the app did not log").toEqual([]);
    },
    { auto: true },
  ],
  // What a shared page logs in an `afterAll` comes after the last test has read its lines.
  linesAfterTheLastTest: [
    // Playwright reads the fixtures that a fixture needs from this pattern, and this one needs none.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use(undefined);
      expect(unreadLines.splice(0), "lines that the app logged after the last test").toEqual([]);
    },
    { scope: "worker", auto: true },
  ],
});
