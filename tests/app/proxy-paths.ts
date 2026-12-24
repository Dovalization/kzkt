import { buildScenarioRegistry } from "kzkt/registry/loader";

/** What the gate lets through, and what it does not. Two tests read them: the rule, and the gate. */

export const GATED_PATHS = [
  "/designs",
  "/designs/local/ada",
  "/designs/local/ada/checkout",
  "/designs/local/public/",
  "/designs/local/public/a/b",
  "/designs/local/publicx",
  "/designs/local/~public/checkout",
  "/designs/local/x/y",
  "/designs/import/x",
  "/designs/new/x",
  "/designs/newx",
  "/designs/unsaved/",
  "/designs/unsaved/a/b",
  "/designs/unsaved/..",
  "/designs/unsaved/Brave",
  "/designs/unsaved/-brave",
  "/designs/unsaved/brave--otter",
  "/designs/unsavedx",
  "/scenarios/",
  "/scenarios/..",
  "/scenarios/Checkout.fan-out",
  "/scenarios/checkout..fan-out",
  "/scenarios/.checkout",
  "/connections",
  "/designs/github.com",
  "/designs/github.com/acme/designs",
  "/designs/github.com/acme/designs/-/checkout",
  "/brand/kzkt-wordmark-on-light.svg",
  "/design%73",
  "/DESIGNS",
  "/designs//local/ada",
  "/Connections/",
  "/nothing-here.txt",
  "/playground/checkout.fan-out",
];

/** Addresses that no route of the app answers. A visitor reaches the "not found" page, with no sign-in. */
export const UNKNOWN_PATHS = [
  "/nothing-here",
  "/nothing/here/at-all",
  "/playground",
  "/scenarios-admin",
  "/scenarios/checkout.fan-out/x",
  "/sign-in-review",
  "/connect",
  "/connect/github/elsewhere",
];

export const OPEN_PATHS = [
  "/",
  "/sign-in",
  "/opengraph-image.jpg",
  "/icon.svg",
  "/apple-icon.png",
  "/brand/kzkt-wordmark-on-dark.svg",
  "/designs/new",
  "/designs/import",
  "/designs/unsaved",
  "/designs/unsaved/brave-otter",
  "/designs/local/public",
  "/designs/local/public/brave-otter",
  "/scenarios",
  ...[...buildScenarioRegistry().keys()].map((id) => `/scenarios/${id}`),
];
