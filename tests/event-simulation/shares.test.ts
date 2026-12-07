import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the event simulation, on a call that a share of the requests makes, and a cache", () => {
  testRegimesOf("shares");
});
