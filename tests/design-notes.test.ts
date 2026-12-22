import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { toChangeset } from "kzkt/design/changeset";
import { applyCommand, applyCommands } from "kzkt/design/commands";
import { diffDesigns } from "kzkt/design/diff";
import { fromDesignDocument, toDesignDocument } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { buildLadderInputKey, solveKey } from "kzkt/simulation/solver/solve-key";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

const COMPONENTS = buildComponentRegistry();
const SNAPSHOT = {};

const DESIGN: Design = {
  title: "Notes",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2 },
  ],
  edges: [
    {
      id: "client-api",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: 1,
    },
  ],
};

describe("a node's notes", () => {
  it("are trimmed at both ends and keep their lines", () => {
    const { design } = applyCommand(DESIGN, {
      op: "setNodeNotes",
      nodeId: "api",
      notes: "  Capacity from the load test.\nThe p99 is from the dashboard.\n\n",
    });

    expect(design.nodes[1]?.notes).toBe(
      "Capacity from the load test.\nThe p99 is from the dashboard.",
    );
  });

  it("cannot be blank, because clearing them is its own command", () => {
    expect(() =>
      applyCommand(DESIGN, { op: "setNodeNotes", nodeId: "api", notes: " \n " }),
    ).toThrow(/blank/);
  });
});

describe("notes and the solve", () => {
  it("do not change what a solve is keyed by, on a node or an edge", () => {
    const noted: Design = {
      ...DESIGN,
      nodes: DESIGN.nodes.map((node) => ({ ...node, notes: "Why this figure" })),
      edges: DESIGN.edges.map((edge) => ({ ...edge, notes: "Why this timeout" })),
    };

    const workload = buildDefaultWorkload("client");
    const keyOf = (design: Design) =>
      solveKey({ design, workload, registryVersion: "test" }, SNAPSHOT, COMPONENTS);
    const ladderKeyOf = (design: Design) =>
      buildLadderInputKey({ design, workload, registryVersion: "test" }, COMPONENTS);

    expect(keyOf(noted)).toBe(keyOf(DESIGN));
    expect(ladderKeyOf(noted)).toBe(ladderKeyOf(DESIGN));
  });
});

describe("the notes of an edge", () => {
  const withEdgeNotes = (notes: string | undefined): Design => ({
    ...DESIGN,
    edges: DESIGN.edges.map(({ notes: _previous, ...edge }) =>
      notes === undefined ? edge : { ...edge, notes },
    ),
  });

  it.each([
    ["written", withEdgeNotes(undefined), withEdgeNotes("The timeout is the client default")],
    ["rewritten", withEdgeNotes("Old"), withEdgeNotes("New")],
    ["cleared", withEdgeNotes("Old"), withEdgeNotes(undefined)],
  ])(
    "are a change to the design when %s, and the changeset rebuilds it",
    (_case, before, after) => {
      const diff = diffDesigns(before, after);

      expect(toCanonicalDesignForm(before)).not.toBe(toCanonicalDesignForm(after));
      expect(diff.edgesChanged.map(({ patch }) => Object.keys(patch))).toEqual([["notes"]]);
      expect(
        toCanonicalDesignForm(
          applyCommands(
            before,
            toChangeset(before, after).map(({ command }) => command),
          ).design,
        ),
      ).toBe(toCanonicalDesignForm(after));
    },
  );
});

describe("the param `notes` of a file from before the field", () => {
  const [client, api] = DESIGN.nodes;
  if (!client || !api) throw new Error("the design should hold a client and an api");

  const read = (node: Design["nodes"][number]): Design["nodes"][number] | undefined => {
    const written = toDesignText(toDesignDocument({ ...DESIGN, nodes: [client, node] }));
    return fromDesignDocument(parseDesignText(written).document).nodes.find(
      (each) => each.id === "api",
    );
  };

  it("becomes the notes of the node when the file is read", () => {
    expect(read({ ...api, params: { notes: "  Pool sized for the March peak \n" } })).toEqual({
      ...api,
      notes: "Pool sized for the March peak",
    });
  });

  it("keeps the other params of the node", () => {
    expect(
      read({ ...api, params: { concurrency: 64, notes: "Pool sized for the March peak" } }),
    ).toEqual({ ...api, params: { concurrency: 64 }, notes: "Pool sized for the March peak" });
  });

  it("goes after notes that the node already has, and loses no text", () => {
    expect(read({ ...api, notes: "From the dashboard", params: { notes: "Pool sized" } })).toEqual({
      ...api,
      notes: "From the dashboard\n\nPool sized",
    });
  });

  it("goes when it is blank", () => {
    expect(read({ ...api, params: { notes: "  " } })).toEqual(api);
  });
});
