import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the referee, on how calls combine: a chain, a timeout, and calls in parallel or in sequence", () => {
  testRegimesOf("composition");
});
