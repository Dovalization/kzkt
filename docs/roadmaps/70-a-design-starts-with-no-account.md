# Phase 70 — a design starts with no account

**Status:** done. The deploy of 2026-12-10 at `c327d750` holds it. ADR-046 holds the decision, and it
supersedes ADR-042. This phase replaces the board of Phase 62.

**Goal:** a visitor opens `/designs/new` and gets a named design, empty or from an example. The
tab keeps it across a reload. The playground goes.

## Why now

The repository opens soon, and a reader of a portfolio must be able to use the board with no
account. Phase 62 gave a visitor a board that keeps nothing, at one public route. On 2026-12-10
the product owner found that the route repeats the scenarios, and that a reload and a sign-in
both lose the work. ADR-046 gives the reasons.

## What the product owner decided

| Subject                             | Decision                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| How a design starts                 | `/designs/new`, for a visitor and for a signed-in user                                    |
| The name of a new design            | An adjective and an everyday thing, for example `velvet-teapot`                           |
| The name of a design from a starter | The slug of the starter's title, for example `checkout-fan-out`, with a suffix on a clash |
| A name that is already taken        | Each design name in the workspace, and each unsaved design in the tab                     |
| The title from the name             | Sentence case: `velvet-teapot` becomes "Velvet teapot"                                    |
| The address of a visitor's design   | `/designs/unsaved/<name>`                                                                 |
| `/designs/unsaved` with no design   | A page that says so, with a way to start one. It never makes a design by itself           |
| Where the starters are              | Links on the New design card of the menu, to `/designs/new?starter=<id>`                  |
| Old `/try` links                    | No redirect. Nobody outside the project has the link                                      |
| The share link of Phase 69          | It stays decided, and it opens as an unsaved design                                       |

## What changes in an address

`new` and `unsaved` become reserved words after `/designs/`, beside `local` and `import` from
Phase 38. Next resolves a static segment before a catch-all, so each word is safe. A host name
has a dot in it, so it cannot collide with one.

## Steps

0. The journeys pass at the number of workers that they run with.
1. ADR-046, the text of invariant 12, and the records of Phases 70 to 72.
2. The name generator, with a test that each pair agrees with `toDesignName`.
3. The tab store: the text of a design file in `sessionStorage`, parsed when it is read. A write
   that the quota refuses gives a sentence that a person can read.
4. The scene: an open design is kept in the workspace or in the tab, and never both.
5. The routes: `/designs/new`, `/designs/unsaved/<name>`, `/designs/unsaved`, and their
   exemptions by exact shape.
6. The menu: New design for everyone, with the starters. A visitor sees only the cards that
   open.
7. A sign-in comes back to the page where it started.
8. The playground and the old new-design dialog go.
9. The journeys: a visitor with no session, and one test with a session.

## What the build found

**Step 0: the journeys ran with too many workers for one machine.** At the default count, half
the cores, the commit journey of `design-files.spec.ts` failed in each run of the six design
journeys. The snapshot of its own page showed the commit control still disabled after 15
seconds.

Git runs in the browser, and four browsers that draw a board shared one fanless machine and one
dev server. At two workers, three runs passed, in 1.5 to 1.7 minutes. At the default count, the
run took 1.6 minutes. So `playwright.config.ts` sets two workers. A longer wait would hide the
cause. The same cause is why the suites of parallel sessions take turns.

**Step 2: the words of a name.** The product owner chose the words on 2026-12-10: 88 adjectives
and 122 nouns. An adjective says how a thing looks or feels, and never how it behaves or what mood
it is in. The name is the title over a board that reports whether a system holds, so "Steady
kettle" makes a claim that the model did not make.

A noun is one word and a thing in a house. It has no second meaning, and it is not the name of
software. A word that a later change adds obeys the same rule.

**Step 7: the check of where a sign-in returns to.** The check on the sign-in page let three
forms through: `/\host`, encoded slashes, and a path with a tab or a line break. It did so from
Phase 9 on 2026-08-07 until this step. A browser can read each of these as `//host`. `src/shared/utils/local-path.ts` is
now the one check, and the sign-in page and the sign-in actions both use it.

**Step 5: the address of a design from an example is long on purpose.** Its name is the slug of the
whole title of the example, as the product owner decided on 2026-12-10. So the address is
`/designs/unsaved/the-checkout-that-retries-itself-down`, and not a drawn name.

**The header at 1,024 px.** The header puts the design title in the centre of the bar, and the
controls of a visitor take 430 px. So at 1,024 px a long title ended under them. The product owner chose to cut the title
short with an ellipsis and to make 1,024 px the narrowest supported width. For a visitor at that
width, the header shows about 100 px of the title. The browser tab and the hover text show all of
it.

**A node kept its ports after its line was gone.** The board's store held the target node of a
line in the air in a field of its own. A change of mode, or a palette that closed, ended
the line and left that field set. The next placement from the palette then drew the ports of
that node. The board refused a click on the edge that left it, with "No room there", where the
same click splices the card in. The node is now part of the line's gesture, so it ends with the line
(`a780d46e`).

## Done when

The deployed app gives a visitor a design that survives a reload. A second tab on the same
address gets a page that says why it is empty. The playground is gone, and each route that
needs an account still redirects to sign-in.
