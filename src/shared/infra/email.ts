import "server-only";

import { getEnv } from "./env";

export interface CollaboratorInviteEmail {
  to: string;
  designTitle: string;
  designUrl: string;
  invitedByName: string;
  role: "viewer" | "editor";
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

/**
 * Notifies an invited collaborator via Resend's REST API. A raw `fetch`
 * rather than the `resend` package, matching the sibling `axm` project's
 * choice — the SDK pulls in `@react-email/render` as a peer for one POST
 * request's worth of value.
 *
 * Logs to the console instead of sending when `RESEND_API_KEY` or
 * `RESEND_EMAIL_FROM` is unset, so local dev never needs a real key — same
 * fallback `axm` uses for its magic-link email.
 */
export async function sendCollaboratorInviteEmail(invite: CollaboratorInviteEmail): Promise<void> {
  const { RESEND_API_KEY, RESEND_EMAIL_FROM } = getEnv();

  if (!RESEND_API_KEY || !RESEND_EMAIL_FROM) {
    console.log(
      `\n[email] ${invite.invitedByName} invited ${invite.to} as ${invite.role} on "${invite.designTitle}":\n  ${invite.designUrl}\n  (configure RESEND_API_KEY and RESEND_EMAIL_FROM to send real emails)\n`,
    );
    return;
  }

  const access = invite.role === "editor" ? "edit" : "view";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: RESEND_EMAIL_FROM,
      to: invite.to,
      subject: `${invite.invitedByName} shared "${invite.designTitle}" with you`,
      html: `
        <p>${escapeHtml(invite.invitedByName)} gave you ${access} access to <strong>${escapeHtml(invite.designTitle)}</strong>.</p>
        <p><a href="${invite.designUrl}">Open the design</a></p>
      `,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Resend error (${response.status}): ${text}`);
  }
}
