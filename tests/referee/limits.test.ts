import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the referee, on a full thread pool, a full queue, and a stall with retries", () => {
  testRegimesOf("limits");
});
