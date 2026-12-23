import { describe, expect, it } from "vitest";

import { MAX_RESPONSE_LENGTH, toCleanText } from "@/shared/errors/clean-text";

/** What the other side of a failed request says goes on a screen and into the clipboard. */

/** The character that shows the text after it from right to left. */
const TURN_AROUND = String.fromCodePoint(0x202e);

const PICTURE = `<img src="data:image/png;base64,${"iVBORw0KGgo".repeat(6_000)}">`;

describe("what another side said, cleaned", () => {
  it.each([
    ["Repository not found.\n", "Repository not found."],
    ["  one \r\n\t two\u0000 three  ", "one two three"],
    [`a ${TURN_AROUND}gnp.exe file`, "a gnp.exe file"],
    ["2 < 3 and 5 > 4", "2 < 3 and 5 > 4"],
  ])("is one line of its own words: %j", (said, shown) => {
    expect(toCleanText(said)).toBe(shown);
  });

  it.each(["", "  \n ", "<html><head><title>Down</title></head></html>"])(
    "is nothing where no word is left: %j",
    (said) => {
      expect(toCleanText(said)).toBeUndefined();
    },
  );

  it("keeps the words of a page, and none of its markup, styles, scripts or pictures", () => {
    const page = `<!DOCTYPE html><html><head><title>Unicorn!</title><style>p{color:red}</style></head>
      <body><!-- a note -->${PICTURE}<script>alert("<p>no</p>")</script>
      <p><strong>No server is currently available</strong> to service your request.</p>
      <p>Sorry &amp; thank you.</p></body></html>`;

    expect(toCleanText(page)).toBe(
      "No server is currently available to service your request. Sorry & thank you.",
    );
  });

  it.each([
    ["Denied for ghp_1234567890abcdefABCDEF1234567890abcd today", "Denied for [removed] today"],
    ["token github_pat_11ABCDEFG0_abcdefghijkl used", "token [removed] used"],
    ["glpat-abcDEF123_456-789 expired", "[removed] expired"],
    ["Authorization: Bearer abcdefghijklmnopqrstuvwxyz", "Authorization: [removed]"],
    ["Authorization: Basic eC1hY2Nlc3MtdG9rZW46Z2hwXzEyMw==", "Authorization: [removed]"],
    ["x-access-token:ghs_abc123@host", "[removed]@host"],
  ])("has no credential: %j", (said, shown) => {
    expect(toCleanText(said)).toBe(shown);
  });

  it.each([
    [
      "fatal: unable to access 'https://ada:s3cret@github.com/acme/plans.git/'",
      "fatal: unable to access '[link]'",
    ],
    ["See https://github.com/acme/plans/rules?ref=main. Then retry", "See [link] Then retry"],
    ["POST /login?code=abc&state=def failed", "POST /login failed"],
  ])("has no link and no query string: %j", (said, shown) => {
    expect(toCleanText(said)).toBe(shown);
  });

  it("has a limit", () => {
    const shown = toCleanText("word ".repeat(10_000)) ?? "";

    expect(shown).toHaveLength(MAX_RESPONSE_LENGTH);
    expect(shown.endsWith("…")).toBe(true);
  });

  it.each([
    ["tags that never close", `<p>${"<a ".repeat(60_000)}`],
    ["elements that never close", `<p>${"<script>".repeat(25_000)}`],
    ["words with a dot", "a.".repeat(100_000)],
  ])("reads the worst text in a moment: %s", (_name, said) => {
    const startedAt = performance.now();
    toCleanText(said);
    expect(performance.now() - startedAt).toBeLessThan(1_000);
  });
});
