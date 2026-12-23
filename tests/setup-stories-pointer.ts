import { beforeAll } from "vitest";
import { userEvent } from "vitest/browser";

/**
 * Each story file starts with the real pointer in the corner. The files share one browser, and the
 * pointer stays where the last file left it. A list drawn under it then highlights that row, so a
 * story could pass or fail by the file that ran before it.
 */
beforeAll(async () => {
  await userEvent.hover(document.documentElement, { position: { x: 0, y: 0 }, force: true });
});
