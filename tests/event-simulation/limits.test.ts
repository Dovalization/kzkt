import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the event simulation, on a full thread pool, a full queue, and a stall with retries", () => {
  testRegimesOf("limits");
});
