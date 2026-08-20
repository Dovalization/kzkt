# Milestone 25 — the magic link retires

Sign-in becomes GitHub and nothing else. The email provider, the form that used it, the page
it landed on and the mail it sent all go.

## Status

**Scoped and shipped 2026-08-20.** Parallel to the arc's spine in `docs/GIT-NATIVE.md`.
Depends on nothing.

## Why it goes

`docs/GIT-NATIVE.md`: **forge account required; magic link retires.** Every phase after this
one assumes a forge identity — a design lives in a repository, a commit says who wrote it, a
check runs under somebody's installation. An account with no forge behind it can do none of
that, so it is not a lesser account, it is an account the product has nothing to offer.

## What it costs, named rather than left implicit

**The second-account trick for local development.** `CLAUDE.md` says it plainly: with Resend
unconfigured the link prints to the dev console, "which is how you sign in as a second
account with no second GitHub account". Verifying the owner/editor/viewer split needs two
sessions, and that was how you got one.

Nothing replaces it. A second GitHub account is the honest answer, and it is what a real
deployment has anyway. Worth noting that Phase 27 retires sharing entirely, so the thing the
trick existed to test is itself on the way out.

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

`docs/GIT-NATIVE.md` sequences this as _"removes the adapter's only structural
requirement"_. It removes the only thing that makes the adapter's absence a **throw**:
Auth.js raises `MissingAdapter` for an email provider without one.

It does not make the adapter removable. The adapter still writes the `User` row that
`designs.user_id` points at, and that is load-bearing until designs leave Postgres. This
phase unblocks the demolition; it does not perform any of it.

## The shape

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
