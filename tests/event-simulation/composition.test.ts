import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the event simulation, on how calls combine: a chain, a timeout, and calls in parallel or in sequence", () => {
  testRegimesOf("composition");
});
