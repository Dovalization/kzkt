import "server-only";

import { getEnv } from "./env";

export interface CollaboratorInviteEmail {
  to: string;
  designTitle: string;
  designUrl: string;
  invitedByName: string;
  role: "viewer" | "editor";
}

export interface MagicLinkEmail {
  to: string;
  /** Minted by Auth.js. Single-use, short-lived, and a credential. */
  url: string;
}

/**
 * `designTitle`/`invitedByName` are user-authored strings landing inside raw
 * HTML — an email client renders that HTML, so an un-escaped design title is
 * a markup-injection vector the same way it would be in a browser.
 */
const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  /**
   * What to print instead of sending, when Resend is not configured. A line
   * rather than the rendered HTML, and it has to carry the URL — for a magic
   * link the console *is* the delivery mechanism in local dev.
   */
  fallbackLog: string;
}

/**
 * One POST to Resend's REST API. A raw `fetch` rather than the `resend`
 * package, matching the sibling `axm` project's choice — the SDK pulls in
 * `@react-email/render` as a peer for one request's worth of value.
 *
 * Logs instead of sending when `RESEND_API_KEY` or `RESEND_EMAIL_FROM` is
 * unset, so a fresh clone never needs a real key to exercise either flow.
 */
async function sendEmail({ to, subject, html, fallbackLog }: OutgoingEmail): Promise<void> {
  const { RESEND_API_KEY, RESEND_EMAIL_FROM } = getEnv();

  if (!RESEND_API_KEY || !RESEND_EMAIL_FROM) {
    console.log(
      `\n${fallbackLog}\n  (configure RESEND_API_KEY and RESEND_EMAIL_FROM to send real emails)\n`,
    );
    return;
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: RESEND_EMAIL_FROM, to, subject, html }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Resend error (${response.status}): ${text}`);
  }
}

/** Notifies an invited collaborator that a design has been shared with them. */
export async function sendCollaboratorInviteEmail(invite: CollaboratorInviteEmail): Promise<void> {
  const access = invite.role === "editor" ? "edit" : "view";

  await sendEmail({
    to: invite.to,
    subject: `${invite.invitedByName} shared "${invite.designTitle}" with you`,
    html: `
        <p>${escapeHtml(invite.invitedByName)} gave you ${access} access to <strong>${escapeHtml(invite.designTitle)}</strong>.</p>
        <p><a href="${invite.designUrl}">Open the design</a></p>
      `,
    fallbackLog: `[email] ${invite.invitedByName} invited ${invite.to} as ${invite.role} on "${invite.designTitle}":\n  ${invite.designUrl}`,
  });
}

/**
 * The sign-in link itself, for Auth.js's Resend provider.
 *
 * `url` is minted by Auth.js and is a single-use credential — never logged
 * anywhere but the local-dev console, and never in a message that leaves the
 * machine. That console line is the whole point of the unconfigured branch:
 * it is how you sign in as a second account with no mail server and no second
 * GitHub account.
 */
export async function sendMagicLinkEmail({ to, url }: MagicLinkEmail): Promise<void> {
  await sendEmail({
    to,
    subject: "Your sign-in link",
    html: `
        <p>Click below to sign in. The link works once and expires shortly.</p>
        <p><a href="${url}">Sign in</a></p>
        <p>If you did not ask for this, you can ignore it.</p>
      `,
    fallbackLog: `[auth] magic link for ${to}:\n  ${url}`,
  });
}
