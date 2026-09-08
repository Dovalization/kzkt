---
status: accepted
date: 2026-08-20
deciders:
  - Guilherme Doval
related:
  - Phase 29.5
tags:
  - auth
  - architecture
---

# ADR-032: Identity is pluggable, and entitlement is somebody else's problem

## Context

Drawn from how this works in a real enterprise rather than from first principles. Sign-in
goes through Okta. Access to each application is requested through SailPoint, sitting in the
Okta dashboard. Approval flows and self-service are owned there, and **the applications
themselves know none of it.**

An engineer requests access to the provider, to the app and to the network as three separate
things. Each application only ever sees the result.

## Decision

Support a generic OIDC identity over an `issuer`, rather than a provider per vendor.

Read an entitlement claim. Do not build an entitlement workflow.

## Consequences

- **Identity is not the provider.** An OIDC identity with zero Git provider connections is
  an expressible state rather than a special case. It is a user whose designs are local
  until they connect one.
- **Entitlement is a claim to read, not a workflow to build.** An optional required group,
  checked in the `signIn` callback. Most deployments will not set it, because an identity
  provider does not issue tokens for a user the application is not assigned to. The gate is
  already upstream, and this covers only an application fronting several audiences.
- **It is invisible to everyone else, and that is the mechanism rather than a policy.** With
  no issuer configured there is no provider and no button, so an individual never learns
  single sign-on exists here.
- **It is the first candidate for a paid boundary**, because single sign-on is
  per-deployment configuration already. Drawing a team tier around it later needs no change
  to how it works.
- **It clusters with self-hosting rather than standing alone.** The customer who wants Okta
  is the customer whose Git provider is behind their own boundary. If it is ever scoped, it
  is scoped as one thing.

## Alternatives considered

| Option                                 | Why it lost                                                                              |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| A provider integration per vendor      | An issuer is the standard, and a vendor list needs upkeep forever                        |
| Build request and approval inside KZKT | Rebuilds SailPoint badly, and needs durable non-Design state the demolition just removed |
| No entitlement at all                  | An application fronting several audiences has no other way to tell them apart            |

## References

- An application that answers "should this person have access" itself is one more place
  entitlement lives, which is what central identity exists to prevent.
