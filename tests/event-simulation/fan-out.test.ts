import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the event simulation, on a fan-out of 10, in parallel and in sequence", () => {
  testRegimesOf("fan-out");
});
