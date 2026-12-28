import { useEffect, useRef } from "react";

import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectIssues } from "kzkt/simulation/rules/issues-pipeline";
import { solveWithRetryStorm } from "kzkt/simulation/solver";

import { buildEdgeSelection, buildGroupSelection, buildNodeSelection } from "@/board/store";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteractionStore } from "@/components/canvas/interaction-provider";
import { components, registryVersion, rules } from "@/components/canvas/registry";
import { toRepositoryId } from "@/workspace/repository";

import type { CanvasScene } from "@/app/scenes";
import type { Hovered } from "@/board/hovered";
import type { Camera } from "@/board/projection";
import type { LinkedSubject } from "@/board/subject-links";
import type { EdgeSide } from "kzkt/design/design";
import type { Design } from "kzkt/design/design";
import type { Issue, SolveResult } from "kzkt/simulation/output";
import type { ReactNode, RefObject } from "react";

/**
 * What a canvas component needs before it will draw anything.
 *
 * Most of them take no props at all — they read a design, a solve and a
 * selection out of the six stores `CanvasProviders` nests, and render `null`
 * until those say something. So the interesting part of a story for one is not
 * its arguments, it is the WORLD it is mounted in, and that world is built once
 * here rather than in fifteen story files that would each drift their own way.
 *
 * Two rules this follows, both borrowed from the test suite rather than
 * invented: the scene comes from the real registry corpus (`CLAUDE.md` — the
 * corpus IS the fixture), and the providers are mounted as `CanvasProviders`
 * rather than hand-nested, because a story that arranges them itself proves its
 * own arrangement works instead of the app's.
 */

/**
 * The one starter that produces an issue.
 *
 * `checkout.fan-out` retries two calls with no timeout, so
 * `retry.without-timeout` fires on a freshly seeded board — which is what lets
 * a story show an issues badge, a fix preview or a rule row without anybody
 * having to break something first.
 *
 * It is also the widest starter in the corpus, which is why the ids below run
 * past the four this began with: nine of them, across a cache path, a
 * transactional write and an async tail.
 */
export const FIXTURE_SCENARIO_ID = "checkout.fan-out";

const scenarioOrThrow = () => {
  const scenario = buildScenarioRegistry().get(FIXTURE_SCENARIO_ID);
  if (!scenario) {
    throw new Error(
      `the corpus should carry \`${FIXTURE_SCENARIO_ID}\` — every canvas story is seeded from it`,
    );
  }
  return scenario;
};

/**
 * The scenario's title, which is also the log disclosure's accessible name.
 *
 * Named here rather than spelled in a story because a disclosure is selected by
 * the section it reveals, and `ScenarioPanel` now carries a second button with an
 * `aria-expanded` of its own — the Reset to the starter dialog's trigger. Selecting on the
 * attribute alone matched both.
 */
export const FIXTURE_SCENARIO_TITLE = scenarioOrThrow().title;

/**
 * The starter's node and edge ids, which are hand-authored in the scenario's
 * own YAML and copied verbatim by `buildScenarioStarterDesign`. Named here so a
 * story can say `NODE.store` instead of a bare string nobody can check.
 */
export const NODE = {
  client: "client",
  edge: "edge",
  orders: "orders",
  records: "records",
  history: "history",
  ledger: "ledger",
  notify: "notify",
  mailer: "mailer",
} as const;

export const EDGE = {
  clientToEdge: "client-edge",
  edgeToOrders: "edge-orders",
  ordersToRecords: "orders-records",
  ordersToHistory: "orders-history",
  historyToLedger: "history-ledger",
  ordersToLedger: "orders-ledger",
  ordersToNotify: "orders-notify",
  notifyToMailer: "notify-mailer",
} as const;

/** The seeded document itself, for a story that needs a node or an edge out of it. */
export const seededDesign = (): Design => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should return a design scene");
  return scene.design.design;
};

/** A story that sets the traffic waits for the solve of that traffic, which a busy machine delays. */
export const AFTER_THE_SOLVE = { timeout: 20_000 } as const;

/**
 * The solver's own answer for the seeded design, at a chosen multiplier.
 *
 * Panels that take a `state` prop can then be shown saturated without anybody
 * waiting for it — and without numbers typed into a story that no solve would
 * ever produce together. The registry arrives as an argument because the solver
 * never loads one; that is what keeps it runnable headlessly.
 */
export const solveSeeded = (trafficFactor: number): SolveResult => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should return a design scene");

  const workload = scene.design.workload;
  if (!workload) throw new Error("the fixture scenario should carry a workload");

  return solveWithRetryStorm(
    { design: scene.design.design, workload, trafficFactor, registryVersion },
    { components },
  );
};

/**
 * What the rule corpus says about the seeded design, at a chosen multiplier.
 *
 * Real issues rather than hand-written ones, for the same reason the states
 * are real: an `Issue` invented in a story could describe a subject the
 * matcher would never select, or a severity the rule does not declare, and the
 * panel showing it would prove nothing about what ships.
 */
export const issuesAt = (trafficFactor: number): Issue[] => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should return a design scene");

  const workload = scene.design.workload;
  if (!workload) throw new Error("the fixture scenario should carry a workload");

  return collectIssues(
    rules,
    buildRuleContext(
      scene.design.design,
      solveSeeded(trafficFactor),
      components,
      workload,
      trafficFactor,
    ),
  );
};

/**
 * The seed's own title, for a story that has to find the control carrying it.
 *
 * The rename control's accessible name IS the title — the pencil beside it is
 * `aria-hidden`, so there is no "Rename" string to query by. Reading it from
 * the corpus rather than pasting it keeps the story working when the scenario
 * is reworded.
 */
export const fixtureTitle = (): string => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should return a design scene");
  return scene.design.design.title;
};

/** The scenario as a problem — SLOs graded, issues withheld until submit. */
export const scenarioScene = (): CanvasScene => ({
  name: "scenario",
  attempt: { kind: "account", accountId: "story-account" },
  scenarioId: FIXTURE_SCENARIO_ID,
});

/**
 * The same starter as an ordinary document, with its scenario tag stripped.
 *
 * The tag is what the issues gate keys on, so this is the scene that shows
 * rules firing. It is the shape `tests/components/issues-panel.test.tsx`
 * uses for exactly that reason.
 */
export const designScene = (overrides: Partial<Design> = {}): CanvasScene => {
  const scenario = scenarioOrThrow();
  const design: Design = {
    ...buildScenarioStarterDesign(scenario),
    scenarioId: undefined,
    ...overrides,
  };

  return {
    name: "design",
    design: { id: "story-design", design, workload: scenario.workload },
  };
};

/**
 * The starter's Checkout API calling `callCount` stores, each call with retries and no timeout:
 * one issue on that many calls.
 */
export const manyCallsScene = (callCount: number): CanvasScene => {
  const starter = buildScenarioStarterDesign(scenarioOrThrow());
  const store = starter.nodes.find(({ id }) => id === "records");
  const call = starter.edges.find(({ id }) => id === "orders-records");
  if (!store || !call) throw new Error("the starter should call Order records");

  const numbers = Array.from({ length: callCount }, (_, index) => (index + 1).toString());
  const stores = numbers.map((number) => ({
    ...store,
    id: `shard-${number}`,
    label: `Order shard ${number}`,
  }));
  const calls = numbers.map((number) => ({
    ...call,
    id: `orders-shard-${number}`,
    label: undefined,
    to: { nodeId: `shard-${number}` },
  }));
  const isBefore = ({ id }: { id: string }) => ["client", "edge", "orders"].includes(id);
  const isUpstream = ({ id }: { id: string }) => ["client-edge", "edge-orders"].includes(id);

  return designScene({
    nodes: [...starter.nodes.filter(isBefore), ...stores],
    edges: [...starter.edges.filter(isUpstream), ...calls],
    layout: undefined,
  });
};

/**
 * The same design, living in a repository rather than in Postgres.
 *
 * Its presence is what switches the save path and what makes `useRepositoryBinding`
 * answer at all — invariant 12's interim clause says a design has exactly one
 * home, so this is the OTHER one. A story mounted with it gets the commit path,
 * including the status bar that only exists there.
 *
 * **`workspaceId` is a parameter because a working copy is REAL and durable.**
 * It is a git repository in IndexedDB, so a story that edits or commits leaves
 * that state behind for whatever mounts next — and stories in this suite run in
 * one browser, in file order. Sharing one name is fine while every story only
 * reads; the moment one writes, it needs its own. Naming it after the story is
 * what keeps `Clean` clean when `Unpushed` has just committed.
 */
const ADDRESS = { gitProvider: "github", host: "github.com", projectPath: "acme/platform" };

export const repositoryDesignScene = (workspaceId = "story"): CanvasScene => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should be a design");

  return {
    ...scene,
    design: {
      ...scene.design,
      repository: {
        repositoryId: toRepositoryId(ADDRESS),
        workspaceId,
        designPath: "checkout.design.yaml",
        author: { name: "Ada Lovelace", email: "ada@example.com" },
        remote: {
          ...ADDRESS,
          branch: "main",
          defaultBranch: "main",
          headSha: "8f3c1de0000000000000000000000000000000aa",
          // Derived rather than pasted, so the working copy this seeds opens
          // clean — a hand-written literal would drift from the fixture and
          // show a diff the story never made.
          text: toDesignText(toDesignDocument(scene.design.design, scene.design.workload)),
        },
      },
    },
  };
};

interface Seeded {
  nodeId?: string;
  edgeId?: string;
  groupId?: string;
  /** Multiplies the workload. Above about 4x the corpus starter starts to give way. */
  trafficFactor?: number;
  /**
   * What the pointer is over, for the panels that exist only while hovering.
   *
   * A `Hovered` carries a SCREEN rect, captured once when the pointer entered
   * the mark — which is the whole reason those panels are allowed to be HTML
   * over the canvas at all. A story has no pointer, so it writes the same shape
   * the board would have written.
   */
  hovered?: Hovered;
  /** Where the board looks. `buildCameraFor` builds one that puts a subject where a story needs it. */
  camera?: Camera;
  /** The node or edge that a name in the frame is under the pointer of. */
  linked?: LinkedSubject;
  /** Opens the component palette, which is closed until something triggers it. */
  paletteOpen?: boolean;
  /**
   * Starts an edge out of a port, the state a drag leaves behind.
   *
   * A story has no pointer, and this gesture is the one that outlives one — so
   * it is seeded the same way a selection is, rather than dragged.
   */
  connectingFrom?: { node: string; port: string; side: EdgeSide };
  /** Which point in the log the diff is fixed against. */
}

/**
 * Writes the interaction store after mount.
 *
 * A selection is not a prop anywhere — the board sets it from a pointer event,
 * and the inspector reads it. A story has no pointer, so it reaches the store
 * the same way the board does.
 */
function Seed({
  nodeId,
  edgeId,
  groupId,
  trafficFactor,
  hovered,
  camera,
  linked,
  paletteOpen,
  connectingFrom,
  children,
}: Seeded & { children: ReactNode }) {
  const interaction = useInteractionStore();

  useEffect(() => {
    const { setSelection, setTrafficFactor, setHovered, setPaletteOpen } = interaction.getState();

    if (trafficFactor !== undefined) setTrafficFactor(trafficFactor);
    if (hovered !== undefined) setHovered(hovered);
    if (camera !== undefined) interaction.getState().setCamera(camera);
    if (linked !== undefined) interaction.getState().setLinked(linked);
    // Ahead of the palette, because opening it is what a released edge does and
    // closing it is what abandons one — the order is the behaviour.
    if (connectingFrom) {
      interaction.getState().setGesture({
        kind: "newEdge",
        fromNodeId: connectingFrom.node,
        fromPortName: connectingFrom.port,
        fromSide: connectingFrom.side,
        startScreenPoint: { x: 40, y: 40 },
        currentScreenPoint: { x: 40, y: 40 },
        candidateNodeId: undefined,
      });
    }
    if (paletteOpen !== undefined) setPaletteOpen(paletteOpen);
    if (edgeId) setSelection(buildEdgeSelection(edgeId));
    else if (groupId) setSelection(buildGroupSelection(groupId));
    else if (nodeId) setSelection(buildNodeSelection([nodeId]));
  }, [
    interaction,
    nodeId,
    edgeId,
    groupId,
    trafficFactor,
    hovered,
    camera,
    linked,
    paletteOpen,
    connectingFrom,
  ]);

  return children;
}

/**
 * Mount a story inside a live canvas.
 *
 * It used to pass `isSignedIn: false`, and the comment here claimed that
 * skipped two things reaching a database Storybook does not have. Half of that
 * was true: the flag gated the SCENARIO branch of both the progress load and
 * autosave, and the harness mounts a `"design"` scene, which neither branch
 * ever applied to. Phase 26 removed the flag with the signed-out mode it
 * described.
 *
 * What actually keeps a story off the database is that autosave is debounced
 * and writes only on a CHANGE — a story that renders and asserts never triggers
 * one. A `play` function that edits and then waits out the debounce would, and
 * the stub would throw. Nothing does today; if one ever needs to, the fix is a
 * sink the harness supplies rather than a flag that says "signed out".
 */
export const canvasHarness = (
  options: Seeded & { scene?: CanvasScene; className?: string } = {},
) => {
  const CanvasHarness = (Story: () => ReactNode) => (
    <CanvasProviders scene={options.scene ?? designScene()}>
      <Seed
        {...(options.nodeId !== undefined && { nodeId: options.nodeId })}
        {...(options.edgeId !== undefined && { edgeId: options.edgeId })}
        {...(options.groupId !== undefined && { groupId: options.groupId })}
        {...(options.trafficFactor !== undefined && { trafficFactor: options.trafficFactor })}
        {...(options.hovered !== undefined && { hovered: options.hovered })}
        {...(options.camera !== undefined && { camera: options.camera })}
        {...(options.linked !== undefined && { linked: options.linked })}
        {...(options.paletteOpen !== undefined && { paletteOpen: options.paletteOpen })}
        {...(options.connectingFrom !== undefined && { connectingFrom: options.connectingFrom })}
      >
        <div className={options.className ?? ""}>
          <Story />
        </div>
      </Seed>
    </CanvasProviders>
  );

  return CanvasHarness;
};

/**
 * A stand-in for the board element.
 *
 * Three properties are load-bearing for anything that positions itself against
 * it. `position: relative` makes it the `offsetParent` a menu measures against;
 * an explicit size gives `clientHeight` something to report, since the real
 * `.board` is sized by the workspace grid and is zero-height outside it; and
 * `overflow: hidden` is the clipping the measuring exists to avoid, so a story
 * that gets the placement wrong shows it rather than spilling.
 */
export const boardHost = (className = "h-[560px] w-[820px]") => {
  const BoardHost = (Story: () => ReactNode) => (
    <div className={`board relative overflow-hidden rounded-lg border border-border ${className}`}>
      <Story />
    </div>
  );

  return BoardHost;
};

/**
 * The board element, handed back as a ref.
 *
 * The three hover panels take a `hostRef` because they convert a HOST-relative
 * rect — what the canvas measures in — into the client coordinates a portalled
 * positioner works in. Without a real, sized, positioned element to measure,
 * every one of them anchors at the origin.
 *
 * A render prop rather than the `boardHost` decorator above, because a
 * decorator cannot hand the story the ref it created. `boardHost` stays for the
 * components that only need the element to exist, and this is for the ones that
 * need to hold it.
 */
export function BoardHost({
  children,
  className = "h-[420px] w-[720px]",
}: {
  children: (hostRef: RefObject<HTMLDivElement | null>) => ReactNode;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={hostRef}
      className={`board relative overflow-hidden rounded-lg border border-border ${className}`}
    >
      {children(hostRef)}
    </div>
  );
}

/**
 * A mark's box, in the host's own coordinates.
 *
 * Always the MARK's box rather than the pointer's position — entering a disc
 * from the left and from the right has to put the panel in one place, which is
 * why `Hovered` snapshots the rect at hover-enter rather than tracking.
 */
export const markAt = (x: number, y: number, size = 16) => ({
  minX: x,
  maxX: x + size,
  minY: y,
  maxY: y + size,
});

/**
 * The same design, in a repository with no remote.
 *
 * `git init` with no remote is a repository with zero destinations, which is
 * what `scratch` is — and the difference on screen is one item and one control.
 * Nothing else about the scene changes, which is the decision being shown:
 * every operation takes a repository id and never asks whether it has a remote.
 */
export const localDesignScene = (workspaceId = "story-local"): CanvasScene => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should be a design");

  return {
    ...scene,
    design: {
      ...scene.design,
      repository: {
        repositoryId: `local-${workspaceId}`,
        workspaceId,
        designPath: "checkout.design.yaml",
        author: { name: "Ada Lovelace", email: "ada@example.com" },
      },
    },
  };
};
