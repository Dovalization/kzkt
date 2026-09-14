# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: open-and-frames.spec.ts >> a tree of 1000 nodes >> open time
- Location: tests/perf/open-and-frames.spec.ts:61:5

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.board canvas')
Expected: visible
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 120000ms
  - waiting for locator('.board canvas')
  - Protocol error (Runtime.callFunctionOn): Page crashed.

```

```yaml
- alert: Design · KZKT
- region "Notifications"
- banner:
    - link "KZKT home":
        - /url: /
        - text: KZKT
    - 'button "Stress: a tree of 1000 nodes"'
    - button "Legend and shortcuts"
    - 'button "Account: perf"': P
- banner:
    - radiogroup "Board mode":
        - radio "Layout 1" [checked]
        - radio "Edit 2"
    - button "Freeze the flow animation"
    - button "Lay the design out by flow"
    - button "Board settings"
    - button "Frame the whole design"
    - button "Traffic, 1x, 70% reads · 30% writes": 5.0k rps 70% 30%
    - text: p99 288ms 31% errors
- button "Show the inspector"
- paragraph: Select a node or an edge to see what it is doing.
- region "Issues, changes and commits":
    - tablist:
        - tab "Issues" [selected]
        - tab "History"
    - button "Collapse the panel" [expanded]
    - paragraph: Nothing to report. No rule fired against this design at the traffic it is carrying.
- contentinfo "Status":
    - button "Pushed — main": main
    - button "0 errors, 0 warnings — open Issues": "00"
```

```
Error: The suite's beforeAll did not run
```

# Test source

```ts
  33  |   );
  34  |
  35  | const storedKeyCount = (page: Page): Promise<number> => page.evaluate(() => localStorage.length);
  36  |
  37  | /** Fails when this browser holds any data of the app. */
  38  | export const expectEmptyWorkspace = async (page: Page): Promise<void> => {
  39  |   await page.goto(STORAGE_PROBE);
  40  |   expect(await appDatabases(page), "the workspace holds a database").toEqual([]);
  41  |   expect(await storedKeyCount(page), "the workspace holds stored data").toBe(0);
  42  | };
  43  |
  44  | /** Deletes every design and every stored preference of the app in this browser, then checks. */
  45  | export const emptyWorkspace = async (page: Page): Promise<void> => {
  46  |   await page.goto(STORAGE_PROBE);
  47  |   await page.evaluate(async () => {
  48  |     localStorage.clear();
  49  |     const databases = await indexedDB.databases();
  50  |     await Promise.all(
  51  |       databases.map(
  52  |         ({ name }) =>
  53  |           new Promise<void>((resolve, reject) => {
  54  |             const request = indexedDB.deleteDatabase(name ?? "");
  55  |             request.onsuccess = () => {
  56  |               resolve();
  57  |             };
  58  |             request.onerror = () => {
  59  |               reject(new Error(`Could not delete ${name ?? "a database"}`));
  60  |             };
  61  |             request.onblocked = () => {
  62  |               reject(new Error(`${name ?? "A database"} is still open`));
  63  |             };
  64  |           }),
  65  |       ),
  66  |     );
  67  |   });
  68  |   await expectEmptyWorkspace(page);
  69  | };
  70  |
  71  | /**
  72  |  * One page for a whole suite, in a browser context of its own, checked empty.
  73  |  *
  74  |  * `beforeAll` has no `page` fixture, so this builds the context from the project's own options:
  75  |  * the base URL, the viewport and the saved sign-in.
  76  |  */
  77  | export const openSharedPage = async (browser: Browser, { project }: TestInfo): Promise<Page> => {
  78  |   const { baseURL, viewport, storageState } = project.use;
  79  |   const options: BrowserContextOptions = {
  80  |     ...(baseURL === undefined ? {} : { baseURL }),
  81  |     ...(viewport === undefined ? {} : { viewport }),
  82  |     ...(storageState === undefined ? {} : { storageState }),
  83  |   };
  84  |   const context = await browser.newContext(options);
  85  |   const page = await context.newPage();
  86  |   await expectEmptyWorkspace(page);
  87  |   return page;
  88  | };
  89  |
  90  | /** Waits until the board is drawn and the dev build has put its design store on `window`. */
  91  | export const waitForBoard = async (page: Page): Promise<void> => {
  92  |   await expect(page.locator(".board canvas")).toBeVisible();
  93  |   await page.waitForFunction(() => window.designStore !== undefined);
  94  | };
  95  |
  96  | export interface OpenedDesign {
  97  |   /** The path of the design's board. */
  98  |   address: string;
  99  |   /** The design's name, the last part of its address. */
  100 |   name: string;
  101 | }
  102 |
  103 | const openedDesign = async (page: Page): Promise<OpenedDesign> => {
  104 |   await page.waitForURL(/\/designs\/local\//);
  105 |   await waitForBoard(page);
  106 |   const address = new URL(page.url()).pathname;
  107 |   return { address, name: address.split("/").at(-1) ?? "" };
  108 | };
  109 |
  110 | /** Imports a design file through the import form, the way a user does, and opens its board. */
  111 | export const seedDesign = async (page: Page, designFile: string): Promise<OpenedDesign> => {
  112 |   const designText = readFileSync(designFile, "utf8");
  113 |   await page.goto("/designs/import");
  114 |   await page.getByRole("radio", { name: "Design file" }).click();
  115 |   await page.getByRole("textbox", { name: /design file/i }).fill(designText);
  116 |   await page.getByRole("button", { name: "Save and open" }).click();
  117 |   return openedDesign(page);
  118 | };
  119 |
  120 | /**
  121 |  * What a suite's `beforeAll` opens for the tests after it.
  122 |  *
  123 |  * A holder rather than a `let`, because the lint rule asks for const flow. A test that runs without
  124 |  * its `beforeAll` fails with a message that says so, instead of on an undefined page.
  125 |  */
  126 | export const suiteState = <State extends object>() => {
  127 |   const holder: { current?: State } = {};
  128 |   return {
  129 |     set: (state: State) => {
  130 |       holder.current = state;
  131 |     },
  132 |     get: (): State => {
> 133 |       if (holder.current === undefined) throw new Error("The suite's beforeAll did not run");
      |                                               ^ Error: The suite's beforeAll did not run
  134 |       return holder.current;
  135 |     },
  136 |   };
  137 | };
  138 |
  139 | /** Starts an empty design in this browser from the designs page, and opens its board. */
  140 | export const newDesign = async (page: Page, title: string): Promise<OpenedDesign> => {
  141 |   await page.goto("/designs");
  142 |   await page.getByRole("button", { name: "New design" }).click();
  143 |   await page.getByRole("textbox", { name: "Design name" }).fill(title);
  144 |   await page.getByRole("radio", { name: /This browser/ }).click();
  145 |   await page.getByRole("button", { name: "Create" }).click();
  146 |   return openedDesign(page);
  147 | };
  148 |
```
