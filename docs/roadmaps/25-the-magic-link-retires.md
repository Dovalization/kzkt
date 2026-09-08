# Phase 25 — the magic link retires

Sign-in becomes GitHub and nothing else. The email provider, the form that used it, the page
it landed on and the mail it sent all go.

## Status

**Scoped and shipped 2026-08-20.** Parallel to the arc's spine in `docs/evidence/git-native.md`.
Depends on nothing.

## Why it goes

`docs/evidence/git-native.md`: **forge account required; magic link retires.** Every phase after this
one assumes a forge identity — a design lives in a repository, a commit says who wrote it, a
check runs under somebody's installation. An account with no forge behind it can do none of
that, so it is not a lesser account, it is an account the product has nothing to offer.

## What it costs, named rather than left implicit

**The second-account trick for local development.** `CLAUDE.md` says it plainly: with Resend
unconfigured the link prints to the dev console, "which is how you sign in as a second
account with no second GitHub account". Verifying the owner/editor/viewer split needs two
sessions, and that was how you got one.

**It is replaced, deliberately** — a second GitHub account is a poor answer to a
local-development problem, and this cost was not worth paying. `DEV_SIGN_IN=1` arms a
credentials provider that signs in as any address with no password.

It is an authentication bypass and it is treated as one. Three things guard it:

- **`NODE_ENV === "development"`, an allow-list rather than the `!== "production"` idiom
  used elsewhere in this repo.** A fourth value somebody adds — a `staging` — arms a
  deny-list silently and leaves an allow-list alone. It is off under `test` too, where
  nothing needs it and an armed bypass is one more thing a suite could lean on.
- **An explicit opt-in**, because `NODE_ENV` is what a preview deploy or a container default
  gets wrong. Enabling a bypass should be something a person did on purpose.
- **The decision lives in `shared/infra/dev-sign-in.ts`, not in `auth.ts`**, which is stubbed
  wholesale in tests. A bypass whose guard cannot be tested is a bypass with no guard;
  `tests/dev-sign-in.test.ts` exhausts all nine environments and exactly one is armed.

The form says what it is on its face rather than in a comment, so meeting it on a deployed
site reads as alarming immediately.

Phase 27 retires sharing entirely, so the thing the trick existed to test is on the way out —
but two identities is worth having regardless, and it now costs one environment variable.

## Settled at scoping

### Existing magic-link accounts get a path, and it ships in the same change

This is the arc's open question — _"whether magic-link accounts can be migrated at all. They
own designs, Auth.js links accounts by provider, and they have no forge identity."_

They can, with one option, and the sequencing is the part that matters. Auth.js links by
`provider` + `providerAccountId`, never by email — so a magic-link user signing in with
GitHub gets `OAuthAccountNotLinked` and a second, empty account.
`allowDangerousEmailAccountLinking: true` on the GitHub provider links them instead.

**Its name is a warning about a different situation.** What it guards is the
pre-registration attack: an attacker registers the victim's email at a provider that never
verifies it, the victim later signs in elsewhere, and the accounts merge. Both sides here are
verified — our magic link is verified by the click that is the whole mechanism, and GitHub
returns a verified primary email with `user:email`. Linking two verified claims to the same
address is not the dangerous case.

**It has to ship in the same commit that removes the provider**, and this is the sequencing
finding. Once the magic link is gone, a stranded user cannot sign in at all, so they can
never trigger the link that would rescue them. Enabling it afterwards rescues nobody.

The residual loss is real and is accepted: **a magic-link user whose GitHub primary email
differs from the address they signed up with cannot be matched.** Auth.js compares the
primary only. Their designs become unreachable. Nothing in this repository can say how many
such accounts exist — that is an assertion about a deployment, the same shape as Phase 20's
claim that realtime was live for nobody.

### `VerificationToken` stays, and that is not an oversight

The obvious follow-on is to drop the table. It cannot go yet, and the schema already says
why: `Session` and `VerificationToken` "stay empty in practice… Both models exist because
the adapter references `prisma.session` and `prisma.verificationToken`, so dropping them is a
compile error rather than a saving."

So the table goes when `PrismaAdapter` does, in the demolition — not here.

### The arc's reason for this phase is half right, and the half matters

`docs/evidence/git-native.md` sequences this as _"removes the adapter's only structural
requirement"_. It removes the only thing that makes the adapter's absence a **throw**:
Auth.js raises `MissingAdapter` for an email provider without one.

It does not make the adapter removable. The adapter still writes the `User` row that
`designs.user_id` points at, and that is load-bearing until designs leave Postgres. This
phase unblocks the demolition; it does not perform any of it.

## What was deleted

Deleted: `components/auth/email-sign-in-form.tsx`, `app/sign-in/check-email/`,
`stories/app/EmailSignInForm.stories.tsx`, `sendMagicLinkEmail` and the Resend provider.

Edited: `auth.ts` loses the provider and the import; `auth.config.ts` loses `verifyRequest`
and gains the linking option; `sign-in/page.tsx` loses the form; `.env.example` loses the
Resend block's magic-link half.

`shared/infra/email.ts` survives — `sendCollaboratorInviteEmail` still uses it, and that goes
with sharing in Phase 27.

## Done when

- The only way in is GitHub.
- A magic-link user signing in with the same verified email keeps their designs.
- `pnpm check`, `pnpm test`, `pnpm test:db`, `pnpm test:stories` green.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 25 — the magic link retires

**Shipped 2026-08-20.** Full breakdown in `docs/roadmaps/25-the-magic-link-retires.md`.

Sign-in is GitHub and nothing else. Every phase after this assumes a forge identity — a
design lives in a repository, a commit says who wrote it — so an account with no forge behind
it is not a lesser account, it is one the product has nothing to offer.

**The migration path had to ship in the same commit, and that is the finding.** Auth.js links
by `provider` + `providerAccountId`, never by email, so a magic-link user signing in with
GitHub would get `OAuthAccountNotLinked` and a second empty account while their designs stayed
on the first. `allowDangerousEmailAccountLinking` fixes that — and enabling it AFTERWARDS
rescues nobody, because once the link is gone a stranded user cannot sign in to be rescued.

The flag's name is about a situation this is not: it guards the pre-registration attack,
where somebody registers your address at a provider that never verifies it. Both sides here
are verified — our magic link by the click that IS the mechanism, GitHub by returning a
verified primary address. What it does not rescue, named rather than left implicit: a user
whose GitHub PRIMARY address differs from the one they signed up with.

Two things the arc expected that turned out otherwise. **`VerificationToken` stays** — the
schema already said why, since `PrismaAdapter` references `prisma.verificationToken` and
dropping the model is a compile error rather than a saving; it goes when the adapter does.
And the arc's reason for the phase, _"removes the adapter's only structural requirement"_, is
**half right**: it removes the only thing that makes the adapter's absence a THROW, and the
adapter still writes the `User` row `designs.user_id` points at. This unblocks the demolition
rather than performing any of it.

The cost is the second-account trick for local development — `CLAUDE.md` named the printed
console link as how you sign in twice with one GitHub account. Nothing replaces it, and Phase
27 retires the sharing it existed to test.

A leftover from Phase 26 went with it: the sign-in page still offered "Try a scenario without
signing in", which stopped being true when scenarios went behind the gate.
