import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the referee, on a fan-out of 10, in parallel and in sequence", () => {
  testRegimesOf("fan-out");
});
