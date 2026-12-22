import { expect, test } from "@playwright/test";

import { selectEdge, selectNode } from "./board";
import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * Tab alone goes through every control of the inspector, in order, and Shift+Tab comes back the
 * same way. A panel beside the inspector may take the focus between two controls, as a setting's
 * source does, and gives it to the next one. The keys are real presses, because the panels decide
 * where Tab goes and a simulated Tab does not meet their focus guards.
 */
test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

const INSPECTOR = '[data-slot="sidebar-container"]';

/**
 * Reads the inspector's controls in tab order, in the page. A control is known by its name: the
 * card above the settings draws its buttons again when the solve answers, and folds to one line
 * when the inspector scrolls, so an element or a place does not last a walk.
 */
const inThePage = ([inspectorSelector, task]: readonly [
  string,
  { read: "names" } | { read: "focus" } | { focus: number },
]) => {
  const inspector = document.querySelector(inspectorSelector);
  if (!inspector) throw new Error("the inspector should be open");
  const controls = [...inspector.querySelectorAll<HTMLElement>("*")].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled, [data-base-ui-focus-guard]") &&
      element.closest('[hidden], [inert], [aria-hidden="true"]') === null &&
      element.checkVisibility(),
  );
  const nameOf = (control: HTMLElement): string => {
    const label = control.id === "" ? null : document.querySelector(`label[for="${control.id}"]`);
    const name =
      control.getAttribute("aria-label") ?? label?.textContent ?? control.textContent ?? "";
    return `${control.tagName.toLowerCase()} ${name.trim()}`;
  };
  // A node named after its component has two controls of that name: the name and the component.
  const names = controls.map((control, index) => {
    const name = nameOf(control);
    const before = controls.slice(0, index).filter((other) => nameOf(other) === name).length;
    return before === 0 ? name : `${name} (${String(before + 1)})`;
  });
  if ("focus" in task) {
    controls.at(task.focus)?.focus();
    return null;
  }
  if (task.read === "names") return { names };

  const focused = document.activeElement;
  const previous = document.querySelector("[data-walk-last]");
  const isStuck = previous !== null && previous === focused;
  previous?.removeAttribute("data-walk-last");
  if (!(focused instanceof HTMLElement)) return { place: "elsewhere" as const, isStuck };
  focused.dataset.walkLast = "";
  const index = controls.indexOf(focused);
  if (index >= 0) return { place: names[index], isStuck };
  const isInPanel = focused.closest("[data-side]") !== null && !inspector.contains(focused);
  return { place: isInPanel ? ("panel" as const) : ("elsewhere" as const), isStuck };
};

const readNames = async (page: Page): Promise<string[]> => {
  const result = await page.evaluate(inThePage, [INSPECTOR, { read: "names" }] as const);
  if (result === null || !("names" in result)) throw new Error("the inspector should be open");
  return result.names;
};

/**
 * Where the focus is: a control's name, a panel beside the inspector, or elsewhere. It also says
 * whether the focus is still on the element of the last read, which is a key that moved nothing.
 */
const readFocus = async (page: Page) => {
  const result = await page.evaluate(inThePage, [INSPECTOR, { read: "focus" }] as const);
  if (result === null || !("place" in result)) throw new Error("the inspector should be open");
  return result;
};

const focusControl = async (page: Page, index: number): Promise<void> => {
  await page.evaluate(inThePage, [INSPECTOR, { focus: index }] as const);
};

/** Presses the key until the focus leaves the inspector and its panels, and returns the controls met. */
const walk = async (
  page: Page,
  key: "Tab" | "Shift+Tab",
  pressesLeft: number,
  met: readonly string[] = [],
): Promise<string[]> => {
  if (pressesLeft === 0) throw new Error(`${key} did not leave the inspector`);
  const { place, isStuck } = await readFocus(page);
  expect(isStuck, `${key} does not move the focus after ${String(met.at(-1))}`).toBe(false);
  if (place === undefined || place === "elsewhere") return [...met];
  const metNow = place === "panel" ? met : [...met, place];
  await page.keyboard.press(key);
  return walk(page, key, pressesLeft - 1, metNow);
};

/** The names once the solve and the blast radius have answered, and the card stops changing. */
const readSettledNames = async (page: Page): Promise<string[]> => {
  await expect
    .poll(async () => {
      const before = await readNames(page);
      await page.waitForTimeout(500);
      const after = await readNames(page);
      const isWaiting = after.some((name) => name.includes("checking"));
      return !isWaiting && before.join("|") === after.join("|");
    })
    .toBe(true);
  return readNames(page);
};

const expectAWalkBothWays = async (page: Page): Promise<void> => {
  await expect(page.locator(INSPECTOR)).toBeVisible();
  const names = await readSettledNames(page);
  expect(names.length).toBeGreaterThan(3);

  await focusControl(page, 0);
  expect(await walk(page, "Tab", names.length * 3)).toEqual(names);

  await focusControl(page, -1);
  expect(await walk(page, "Shift+Tab", names.length * 3)).toEqual([...names].reverse());
};

for (const label of ["Payments", "Checkout API", "Shoppers", "API gateway", "Orders"]) {
  test(`Tab and Shift+Tab go through every control of the node ${label}`, async ({ page }) => {
    await selectNode(page, label);
    await expectAWalkBothWays(page);
  });
}

for (const edgeId of ["checkout-orders", "payments-provider"]) {
  test(`Tab and Shift+Tab go through every control of the edge ${edgeId}`, async ({ page }) => {
    await selectEdge(page, edgeId);
    await expectAWalkBothWays(page);
  });
}
