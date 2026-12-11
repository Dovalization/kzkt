# Security

## How to report a problem

Use the private vulnerability reporting of GitHub: open the **Security** tab of this repository
and select **Report a vulnerability**. Do not open a public issue for a security problem.

Tell us what you did, what happened, and which version or commit you used. We reply in the
report.

## The surface that matters most

The app keeps no design data on a server. A design is a file in a git repository, and the copy
in a browser is in IndexedDB. Most of the app runs in the browser, so most of its code cannot
reach a secret.

**The git proxy is the exception.** `src/app/api/git/` forwards the git smart-HTTP protocol to a
Git provider, because a browser cannot reach that protocol directly (ADR-030). It adds the
signed-in user's token to each request. A defect here can leak a token or make the app an open
relay. The guards are in `src/git-provider/git-proxy.ts`, and `tests/git-proxy.test.ts` tests
them:

- The request must have a session.
- The host must be one that the user connected.
- The path must be a git smart-HTTP path.
- A request body has a size limit of 50 MB, and each session has a rate limit.

A report about the proxy, the sign-in, or a route that needs no account is the most useful.
`src/proxy-exemptions.ts` holds the full list of routes that need no account, and
`tests/proxy-exemptions.test.ts` tests it. The list has these routes (ADR-046):

- `/`, the menu, and `/opengraph-image.jpg`, the picture of a link preview.
- `/sign-in`, and each route below it.
- `/designs/new`, `/designs/import`, `/designs/unsaved`, and one name below it.
- `/scenarios`, and one scenario id below it.

## Out of scope

- The developer sign-in. It is an authentication bypass for local development, and a build
  without `NODE_ENV=development` and `DEV_SIGN_IN=1` does not contain it.
- Figures that the solver gets wrong. Open an issue with the template for a figure that
  disagrees with a measurement.
