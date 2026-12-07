// Saves a signed-in session for the step 7 measurements, to a file outside the repository.
//
// Google refuses a sign-in in a browser that automation launched. So the product owner signs in
// with GitHub in an ordinary Chrome window first, with a profile of its own and a debugging port:
//
//   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
//     --user-data-dir=<profile folder> --remote-debugging-port=9333 --no-first-run \
//     http://localhost:3000/designs
//
// Nothing attaches to that window during the sign-in. After it, this script attaches, checks that
// the session reaches the repository, saves the session and closes the window:
//
//   pnpm exec tsx docs/evidence/testbeds/product-audit/perf-sign-in.ts <storage-state.json> <owner/repository> [production origin]
//
// The production build runs on another port and reads the same cookie, because a cookie belongs to
// the host and not to the port, and both servers read the same AUTH_SECRET. With a production
// origin, the script also opens the designs page there with the saved session.
import { chromium, type Page } from "playwright";

const [statePath, repositoryName, productionOrigin] = process.argv.slice(2);
if (!statePath || !repositoryName)
  throw new Error(
    "usage: perf-sign-in.ts <storage-state.json> <owner/repository> [production origin]",
  );

const debuggingEndpoint = "http://localhost:9333";
const devOrigin = "http://localhost:3000";

// The list of repositories arrives after a request to GitHub, so this waits for the page text and
// not for one element.
const listsTheRepository = async (page: Page): Promise<boolean> =>
  page
    .waitForFunction((name) => document.body.innerText.includes(name), repositoryName, {
      timeout: 60_000,
    })
    .then(() => true)
    .catch(() => false);

const main = async () => {
  const signedInBrowser = await chromium.connectOverCDP(debuggingEndpoint);
  const [signedInContext] = signedInBrowser.contexts();
  if (!signedInContext) throw new Error("The Chrome window has no browser context");

  const page = await signedInContext.newPage();
  await page.goto(`${devOrigin}/designs`);
  if (!(await listsTheRepository(page))) {
    throw new Error(`${repositoryName} is not listed on ${devOrigin}. Sign in with GitHub first.`);
  }

  await signedInContext.storageState({ path: statePath });
  console.log(`Saved the session to ${statePath}`);

  const browserSession = await signedInBrowser.newBrowserCDPSession();
  await browserSession.send("Browser.close");

  if (!productionOrigin) return;

  const browser = await chromium.launch();
  const productionContext = await browser.newContext({ storageState: statePath });
  const productionPage = await productionContext.newPage();
  await productionPage.goto(`${productionOrigin}/designs`);
  const isSignedIn = await listsTheRepository(productionPage);
  console.log(
    isSignedIn
      ? `The session works on ${productionOrigin}`
      : `The session does not work on ${productionOrigin}. The page is ${productionPage.url()}`,
  );
  await browser.close();
};

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
