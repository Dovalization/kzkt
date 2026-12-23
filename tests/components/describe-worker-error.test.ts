import { describe, expect, it } from "vitest";

import { describeWorkerError } from "@/components/canvas/describe-worker-error";

describe("describeWorkerError", () => {
  it("gives the message of a worker error with its file and line", () => {
    const text = describeWorkerError({
      message: "Uncaught TypeError: Cannot read properties of null (reading 'map')",
      filename: "http://localhost:3000/_next/static/chunks/solve.worker.js",
      lineno: 7995,
    });

    expect(text).toBe(
      "Uncaught TypeError: Cannot read properties of null (reading 'map') (http://localhost:3000/_next/static/chunks/solve.worker.js:7995)",
    );
  });

  it("keeps the shape when the browser gives no file and no line", () => {
    expect(describeWorkerError({ message: "", filename: "", lineno: 0 })).toBe(" (:0)");
  });
});
