import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the referee, on a call that a share of the requests makes, and a cache", () => {
  testRegimesOf("shares");
});
