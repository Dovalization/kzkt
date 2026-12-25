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
relay. The guards are in `src/git-provider/git-proxy.ts`, and `tests/git-provider/git-proxy.test.ts` tests
them:

- The request must have a session.
- The host must be one that the user connected.
- The host must be the host of this deployment's client (`AUTH_GITHUB_HOST`, `AUTH_GITLAB_HOST`). `/connect` refuses all other hosts.
- The path must be a git smart-HTTP path.
- A request body has a size limit of 50 MB, and each session has a rate limit.
- An answer goes out with one of the four types of git, or as plain text, so a browser never reads it as a page of the app. `tests/app/git-proxy-route.test.ts` tests this.
- An answer that the Git provider gave has a mark, so the app never takes a refusal of its own for one of the Git provider.

**The key route is the second exception.** `src/app/api/workspace-key/` gives the signed-in
account the key of its "My local designs" (ADR-047). It derives the key with HKDF from
`WORKSPACE_KEY_SECRET` and the account id, so it stores no key and no design. With no session,
`proxy.ts` answers 401 before the route runs. With a session that has no account id, the route
answers 404. The answer that holds the key has `Cache-Control: no-store`. `tests/app/workspace-key-route.test.ts`
tests it. A defect here can give an account the key of another account.

The encryption protects the private store from a reader of the profile who has no valid session.
It does not protect it from a person who has the signed-in session, a browser extension, or
malware on the machine.

The encryption covers the text of each file in the private store, a design included. It does not
cover the number of the account, or the names of repositories, designs and branches. It also does
not cover the number of files, their sizes, or the time of each last write. A reader of the profile
with no session can read all of these in the database. A person who already has the exact text of a
file can confirm that the store holds it.

Two lists in `localStorage` hold names too: the recent designs, and the branch that each design
opens on. A sign-out deletes the lists of the account, and not the database.

A sign-out also leaves a mark with its time, in a cookie of its own. The server refuses each
session that began before the mark. So an answer that was on its way during the sign-out cannot
bring the session back. A person who can change the cookies of the profile can delete the mark.

A session can also end without a sign-out: it expires, or its cookie goes. An open tab then keeps
the key in memory. So a signed-in tab asks `/api/auth/session` each time it becomes visible, and
each time a server answers 401. If the session ended, the tab deletes the key and the lists, and
loads the start page again. It does not poll, so a tab that stays visible keeps the key until one
of these events.

A report about the proxy, the sign-in, or a route that needs no account is the most useful.
`src/proxy-exemptions.ts` holds the full list of routes that need no account, and
`tests/app/proxy-exemptions.test.ts` tests it. The list has these routes (ADR-047):

- `/`, the menu, and `/opengraph-image.jpg`, the picture of a link preview.
- `/sign-in`, and each route below it.
- `/designs/new` and `/designs/import`.
- `/designs/local/public`, the shared store in this browser, and one name below it.
- `/designs/unsaved`, and one name below it. These old addresses go to the shared store.
- `/scenarios`, and one scenario id below it.

No route under `/api/` is on the list. With no session, `proxy.ts` answers a request to the git
proxy or to the key route with 401, and it does not redirect to the sign-in page.

## Out of scope

- The developer sign-in. It is an authentication bypass for local development, and a build
  without `NODE_ENV=development` and `DEV_SIGN_IN=1` does not contain it.
- Figures that the solver gets wrong. Open an issue with the template for a figure that
  disagrees with a measurement.
