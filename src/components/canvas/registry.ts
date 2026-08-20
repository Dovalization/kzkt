import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES, SCENARIOS } from "kzkt/registry/loader";

/**
 * The one place the canvas reaches the registry.
 *
 * A re-export and nothing more, which is the point: `eslint.config.ts` forbids
 * `kzkt/registry/loader` everywhere under `components/` except here, so the app
 * has a single import site that a future change — a trimmed client payload, a
 * different source — edits once instead of fifteen times.
 *
 * **This was briefly a React context and should not become one again.** The
 * provider held a module constant, so it bought nothing at runtime; what it
 * bought was a seam for mounting the canvas against a fixture registry. That
 * seam serves a use case this project has deliberately deprioritised —
 * `CLAUDE.md` says to prefer editing `registry/` over inventing fixtures,
 * because the corpus IS the test corpus — and all six component tests already
 * mount the real one on purpose. The cost was visible: seven `useMemo`
 * dependency arrays had to list values that are constant for the life of the
 * bundle, satisfying the lint rule while telling a reader nothing.
 *
 * The justification offered at the time was the pure-side fence's "definitions
 * arrive as arguments; nothing here loads them". That rule exists so the engine
 * runs headless — no bundler, no registry, testable with nothing mounted.
 * `components/` is the app shell and is already coupled to the app, so the
 * principle does not carry across.
 */
export const components = COMPONENT_REGISTRY;
export const rules = RULES;
export const scenarios = SCENARIOS;
export const registryVersion = REGISTRY_VERSION;
