import { z } from "zod";

/**
 * Signing in through somebody else's identity provider.
 *
 * **Generic OIDC, not a named vendor.** Okta is the one this was described
 * from, and Entra, Keycloak, Auth0, Authentik and a dozen others speak the same
 * protocol — so the configuration is an `issuer` that Auth.js discovers from,
 * and the button says whatever the deployment calls its SSO. A provider entry
 * per vendor would be a list nobody finishes.
 *
 * **Entitlement is read here, never decided here.** In the enterprise this is
 * modelled on, access to each application is requested and approved in the
 * identity layer — an access-governance app sitting in the IdP dashboard, with
 * reviewers and self-service flows — and the applications themselves know none
 * of it. Two consequences:
 *
 * - Most of the gate is already upstream. An IdP will not issue tokens for a
 *   user the application is not assigned to, so an unentitled person cannot
 *   complete the flow at all. KZKT needs nothing for that to be true.
 * - What is left is the case where one IdP application fronts several
 *   audiences, so `SSO_REQUIRED_GROUP` narrows it by a claim. That is reading
 *   an answer, not making one, and it stays optional because the common
 *   deployment does not need it.
 *
 * Building the request-and-approval flow itself would mean rebuilding the
 * governance tool badly, and putting entitlement in one more place than the
 * organisation already keeps it. `docs/GIT-NATIVE.md` records that as a
 * direction rather than a gap.
 */

/** What a deployment configures. All-or-nothing: a half-set provider is absent. */
export interface SsoEnvironment {
  SSO_ISSUER?: string | undefined;
  SSO_CLIENT_ID?: string | undefined;
  SSO_CLIENT_SECRET?: string | undefined;
  SSO_NAME?: string | undefined;
  SSO_REQUIRED_GROUP?: string | undefined;
}

/** Everything the provider entry needs, once it is known to be configured. */
export interface SsoConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** What the button says. A deployment calls its own SSO whatever it calls it. */
  name: string;
}

/**
 * The configuration, or nothing.
 *
 * Returning the config rather than a boolean is what stops the caller reading
 * the same four variables again and narrowing them a second time — the shape
 * `devSignInEnabled` could get away without, because it gates nothing that
 * needs values.
 */
export const ssoConfigFrom = (environment: SsoEnvironment): SsoConfig | undefined => {
  const { SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET } = environment;
  if (!SSO_ISSUER || !SSO_CLIENT_ID || !SSO_CLIENT_SECRET) return undefined;

  return {
    issuer: SSO_ISSUER,
    clientId: SSO_CLIENT_ID,
    clientSecret: SSO_CLIENT_SECRET,
    // Not "OIDC", which names a protocol rather than a thing anybody
    // recognises on a button.
    name: environment.SSO_NAME || "Single sign-on",
  };
};

/**
 * The claim carrying group membership.
 *
 * `groups` is what every IdP that sends them at all calls them, and a profile
 * that sends none is parsed as sending none rather than as being malformed —
 * an IdP not configured to release the claim is the ordinary case, not an
 * error, and it is why the check below refuses rather than throws.
 */
const GroupClaim = z.object({ groups: z.array(z.string()).optional() });

/**
 * Whether this profile may sign in.
 *
 * No required group means yes, and that is the common deployment: the IdP
 * decided by assigning the application, so a second gate here would only be a
 * second place to keep the same list.
 *
 * With one, absence is a refusal rather than a pass. An IdP that stopped
 * sending the claim — a scope removed, a mapping renamed — would otherwise turn
 * the gate off silently, which is the failure mode a gate exists to not have.
 */
export const isEntitled = (profile: unknown, requiredGroup: string | undefined): boolean => {
  if (!requiredGroup) return true;

  const parsed = GroupClaim.safeParse(profile);
  return parsed.success && (parsed.data.groups?.includes(requiredGroup) ?? false);
};
