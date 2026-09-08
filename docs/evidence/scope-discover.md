# Discover, read against what a stranger actually reaches — 2026-08-31

`docs/evidence/design-doc.md` settled the funnel on 2026-08-23: **Discover → Try → Keep → Defend**, with
Discover as the wedge because the gate cannot be one — `kzkt check` on a repository with no
designs reports nothing, so the CLI is inert on every repository that has not already
adopted it. The decision's own words for what Discover is:

> What an engineer actually meets first is a picture. They see a canvas with traffic running
> through it — a video, a screenshot, a GIF — and understand in one glance that this is a
> system design tool. That understanding is the wedge, and it is available before any
> install, any account and any repository.

That entry listed three consequences and **all three are struck as done** at Phases 44/45.
So the step has no remaining written scope, and this is the fifth kind of scoping note: not
a phase proposed, and not an audit of claims, but **a step whose scope was closed by
completing its examples rather than its subject.**

The finding is that the three consequences were all about the picture being GOOD. None of
them was about the picture being REACHABLE, and that is the half that is missing.

## 1. What a stranger reaches today

`src/proxy-exemptions.ts` is the whole public surface. Two entries:

| Route      | What it is                                       |
| ---------- | ------------------------------------------------ |
| `/`        | the menu                                         |
| `/sign-in` | so the gate's own redirect has somewhere to land |

Everything else redirects. `/scenarios` was a third and Phase 26 removed it, on the rule
that file still states: _"An account is required for everything the app DOES; what is public
is the menu that describes it."_

So `/` is it. `src/app/page.tsx` renders a heading, two counts and three cards — Designs,
Scenarios, Import. **Every card leads to `/sign-in`.** There is not one pixel of canvas on
the only page a stranger can load.

**The picture exists in exactly one place: `docs/media/traffic-sweep.gif`, in the README.**
You have to already be on the repository to see it. That is the wedge behind the moat.

## 2. And the link preview has no picture either

`src/app/layout.tsx` declares `title`, `description`, `applicationName` and `authors`. It
declares **no `openGraph`, no `twitter`, and there is no `opengraph-image` file anywhere
under `src/app/`.**

A KZKT link pasted into Slack, a group chat or a post renders as a text card. This is worth
naming separately from §1 because it is EARLIER in the funnel than the landing page:
somebody sharing a link is how a stranger arrives at all, and the preview is what decides
whether they follow it. The strategy says the picture is available "before any install, any
account and any repository" — a link preview is before the site, too.

Cheaper than the landing page and arguably higher-leverage. It should not wait for it.

**Landed 2026-09-01, and it was three files rather than two.** `src/app/opengraph-image.jpg`
with its `.alt.txt` sibling, `openGraph`/`twitter` on the root layout, and `metadataBase`
built from `AUTH_URL` — reusing the variable rather than minting a second one, because
`.env.example` already pins it to the stable host for the identical reason a preview needs
one: Vercel gives every deployment its own name, and a card whose image URL names a
superseded deployment goes blank.

The third file is the finding. **`proxy.ts` gated the image**, so
`/opengraph-image.jpg` answered a crawler with a 307 to `/sign-in` — and nothing about that
is visible from the tags, which are perfectly well-formed either way. The metadata reads
correctly in the HTML, in review and in every test, and the card renders blank in the one
place it exists to work. It went in `PUBLIC_PATHS` by the rule that file already states —
_"the app's own work needs an account; describing that work does not"_ — with a test that
pins reachability rather than policy, since no other assertion in the suite can tell the two
apart.

It is the same shape as the defect this note is about, one layer down: the picture existed
and was not reachable. Verified the way the note argues for — `curl` with no session, 200
and 78,117 bytes, the exact file on disk.

The rest of §7 is untouched and unbuilt.

## 3. What is already built, which is most of it

The demo needs no new engine work, and very little new component work:

| Piece                             | State                                                                                  |
| --------------------------------- | -------------------------------------------------------------------------------------- |
| `readOnly` through the providers  | **Built.** `CanvasProviders` → `DesignProvider` → `createDesignStore`; dispatch no-ops |
| A canvas with no server behind it | **Proven.** `src/stories/canvas/harness.tsx` mounts one in headless Chromium           |
| The traffic ramp                  | **Built.** `headroom.tsx`, `SWEEP_MS = 5000` — tuned for reading a board, not a widget |
| Starters with topological width   | **Built** at Phase 44, for exactly this reason                                         |
| `/` already public                | `proxy-exemptions.ts`, which says the list "is expected to GROW"                       |

## 4. Two hazards found by reading, not by assuming

**`accountId` is required on the scenario scene, and it names an IndexedDB.**
`Scene` is `{ name: "scenario"; scenarioId: string; accountId: string }`, and
`scenario/storage/attempt.ts:62` opens `new FS(\`kzkt-attempts-${accountId}\`)`. Mounting a
demo as a scenario with a placeholder account would create a database on a stranger's disk —
which is the one thing invariant 12 genuinely forbids. **A separate `demo`scene arm
makes that unreachable by construction** — the argument`DesignAddress` already makes for
being a union: a shape that cannot express the wrong thing needs no test proving it rejects it.

**The attempt READ is not behind `readOnly`; only the write is.**
`design-provider.tsx:260` runs `readAttempt(accountId, scenarioId)` with no `readOnly`
guard, where the autosave effect at :294 returns early. With a `demo` arm it cannot fire, so
this is belt-and-braces rather than a bug today — but the asymmetry is the kind that becomes
one when somebody adds a third caller.

## 5. The invariant, argued rather than assumed

Invariant 12 says, in as many words, **"there is no local draft and no anonymous canvas."**
A public canvas has to answer that, and "it is read-only" is not on its own an answer.

The argument that it is not the thing invariant 12 removed:

- **Phase 9 removed the signed-out PRODUCT.** The reversal it records is of "the tool works
  signed out and offline". A demo that plays one registry starter and cannot be edited, saved
  or navigated is not the tool working — it is the recording, computed.
- **The invariant's own test does not engage.** It is stated as _"would this storage let
  someone use the tool across a reload without ever having an account?"_ A demo writes
  nothing: no IndexedDB, no `localStorage`, no row. There is no storage for the test to be
  about.
- **Phase 26's rule survives intact.** _"An account is required for everything the app
  DOES."_ Watching a fixed starter saturate is not something the app does for you; it is
  something the app IS. The `/scenarios` removal stands, because a scenario is a problem you
  work — attempt state, submission, grading — and that is use.
- **`proxy-exemptions.ts` already anticipates growth**, and names the next entry: a share
  link, where _"viewing is public and FORKING is the action that needs a session"_ (resolved
  2026-08-07, unbuilt). The same seam, drawn in the same place.

**What this does NOT license, and the boundary is the whole point.** The moment the demo can
be edited, or can carry a design that is not the registry's, or persists anything at all, it
is the anonymous canvas and invariant 12 refuses it. The line is not "read-only" — it is
**nothing of the visitor's survives the tab, because nothing of the visitor's exists.**

Invariant 12 needs an amendment saying this, on the record, before the build. An invariant
that is quietly worked around stops being one.

## 6. The measurement that shapes the loading

`/` is a small server-rendered page today. The board pulls Pixi onto it, and this is the one
page where first paint is the product. Measured from the existing recording:

| Asset                          |   Size |
| ------------------------------ | -----: |
| Poster frame, WebP q82         |  33 KB |
| The whole 5s sweep, MP4 crf 28 | 106 KB |
| The GIF it was made from       | 946 KB |

So the hero is `<video poster>` at **139 KB total, moving before any JavaScript runs**, and
the canvas hydrates behind it and swaps. Three consequences of the numbers:

- **The GIF does not go on the page.** It is nine times the video for the same seconds. It
  stays in the README, where a GIF is what renders.
- **A no-JS visitor still gets the pitch**, which a canvas-only page cannot offer at all.
- **The video is not a placeholder for a missing feature.** It is the Discover artifact in
  its own right; the canvas upgrades it from watching to driving.

**One honest note against the plan.** At 106 KB the video does most of Discover's job on its
own, and the live canvas is a tenth of the page weight away from being _Try_, which the
strategy puts behind the login. The case for the canvas anyway: a stranger can drag the
traffic slider and watch a system they are driving break, and no recording can be driven.
That is Discover with agency rather than Try — nothing is theirs, nothing is saved, and
there is no design of their own to make. Recorded because it is the argument to re-open if
the canvas turns out to cost more than it returns.

## 7. Proposed shape

**Phase 46 — the public canvas.** Numbering is free after 45.

1. ~~**The link preview first**, because it is earlier in the funnel, cheaper, and
   independent: `openGraph`/`twitter` metadata plus an `opengraph-image`.~~ **Shipped alone,
   2026-09-01** — which is what "ship it alone if the rest slips" was for. See §2.
2. **A `demo` scene arm** — `{ name: "demo"; scenarioId }`, no account, unable to reach the
   attempt store.
3. **`readAttempt` behind `readOnly`**, matching its write.
4. **The hero on `/`**: `<video poster>` immediately, canvas hydrated behind `next/dynamic`,
   crossfaded in. `prefers-reduced-motion` holds the poster and skips the ramp.
5. **The surface is board + traffic control + headline.** No account panel, no git bar, no
   inspector, no panels — `headroom.tsx` already argues the board is the readout.
6. **Invariant 12's amendment**, written with §5's argument.

## 8. Open, for the gate

- **Which starter.** `ingest.write-path` is what the README records and has the sharper
  sentence — the event store gives way at 2×, p99 117 → 885 ms, 86% of writes failing by the
  top. `checkout.fan-out` is wider and is the one starter that fires a rule with nothing
  broken by hand. The recording already exists for the first, which is not nothing.
- **Whether the demo is driveable or plays once.** A slider a stranger can drag is the whole
  argument in §6 for building it at all. It is also the thing that most resembles use.
- **Whether `/` keeps its three cards.** They lead to a wall for a signed-out reader. A
  single "Sign in to build your own" is more honest; the cards are right for a signed-in one,
  and the page does not currently know the difference.
