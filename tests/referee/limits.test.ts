import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the referee, on a full pool of request slots, and a stall with retries", () => {
  testRegimesOf("limits");
});
