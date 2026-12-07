import { describe } from "vitest";

import { testRegimesOf } from "./error-table";

describe("the referee, on two callers whose thread pools share one store", () => {
  testRegimesOf("shared-store");
});
