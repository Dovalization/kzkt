import { z } from "zod";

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
export const toSsoConfig = (environment: SsoEnvironment): SsoConfig | undefined => {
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
