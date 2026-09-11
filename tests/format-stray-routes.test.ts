import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

/**
 * A route that names no edge, read and written by the app.
 *
 * The reader keeps it and the writer writes it back, so opening and saving a file never
 * changes it. Only `kzkt fmt` removes it. FORMAT section 6.1; F1 in the Phase 52 record.
 */
describe("a route that names no edge", () => {
  const design: Design = {
    schema: "sdc/design@1",
    title: "Stray",
    nodes: [
      { id: "api", component: "compute.app_server", replicas: 1 },
      { id: "db", component: "storage.sql", replicas: 1 },
    ],
    edges: [{ id: "api-db", from: { node: "api" }, to: { node: "db" }, mode: "sync", fanout: 1 }],
    routes: {
      "api-db": { from: { side: "right" } },
      "gone-edge": { to: { side: "left" } },
    },
  };

  it("comes back from a read and a write exactly as it was", () => {
    const text = toDesignText(toDesignDocument(design, undefined));
    const parsed = parseDesignText(text);
    const again = toDesignText(
      toDesignDocument(fromDesignDocument(parsed.document), toWorkload(parsed.document)),
    );

    expect(text).toContain("gone-edge");
    expect(again).toBe(text);
  });
});
