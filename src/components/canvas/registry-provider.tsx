"use client";

import { createContext, useContext } from "react";

import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES, SCENARIOS } from "@/registry/loader";

import type { ComponentDef } from "@/registry/component";
import type { Rule } from "@/registry/rule";
import type { Scenario } from "@/scenario/scenario";
import type { ReactNode } from "react";

/**
 * The registry, handed to the canvas rather than imported by it.
 *
 * Fifteen client components used to import `@/registry/loader` directly. Each
 * one worked, and collectively they were the one place in the app where a
 * consumer reached out for a definition instead of being given one — the same
 * thing the pure-side ESLint fence forbids in every context with the words
 * "definitions arrive as arguments; nothing here loads them". `components/` was
 * outside that fence and drifted the other way.
 *
 * Three things this buys, none of which needed the server to be the loader:
 * one resolution point instead of fifteen, a canvas that can be mounted against
 * a fixture registry in a test, and no component silently welded to module
 * state it never declared a dependency on.
 *
 * **Deliberately seeded at the client boundary, not threaded from a page.**
 * The registry has to reach the browser either way — invariant 12 puts the
 * engine client-side, so it cannot sit behind a server round trip. As a bundled
 * module it ships once per deploy, minified and HTTP-cached, and Zod-validates
 * once per load. Serialised into an RSC payload instead, it would be re-sent on
 * every navigation to `/designs/[id]`, which is dynamic and auth'd and
 * therefore cached by nothing. `Map` does not cross that boundary either, so it
 * would arrive as an array needing a rebuild whose identity has to stay stable
 * or every memo keyed on the registry breaks.
 *
 * Getting `generated.ts` out of the client bundle is a real and separate
 * problem — it means deciding which parts of a `ComponentDef` the browser
 * actually needs and shipping a projection. That is a payload question. This is
 * a dependency-direction question, and only the second one is answered here.
 */
export interface Registry {
  components: ReadonlyMap<string, ComponentDef>;
  rules: readonly Rule[];
  scenarios: ReadonlyMap<string, Scenario>;
  /** The solve cache's invalidation tag — see `REGISTRY_VERSION`. */
  version: string;
}

interface RegistryProviderProps {
  children: ReactNode;
  /**
   * Omitted in production, where the bundled registry is the only one there
   * is. A test passes a fixture, which is the whole point of the indirection.
   */
  registry?: Registry;
}

/**
 * The bundled registry, built once at module scope.
 *
 * Identity matters as much as content: `COMPONENT_REGISTRY` is a shared `Map`
 * rather than a per-call `loadComponentRegistry()` precisely so a memo keyed on
 * it holds, and wrapping it in a fresh object every render would give that away
 * again. A module constant keeps one identity for the life of the bundle.
 */
const BUNDLED_REGISTRY: Registry = {
  components: COMPONENT_REGISTRY,
  rules: RULES,
  scenarios: SCENARIOS,
  version: REGISTRY_VERSION,
};

const RegistryContext = createContext<Registry | null>(null);

export function RegistryProvider({ children, registry = BUNDLED_REGISTRY }: RegistryProviderProps) {
  return <RegistryContext value={registry}>{children}</RegistryContext>;
}

/**
 * Throws outside a provider rather than falling back to the bundled registry.
 * A silent fallback would make the dependency optional again, which is the
 * state this file exists to end.
 */
export function useRegistry(): Registry {
  const registry = useContext(RegistryContext);
  if (!registry) throw new Error("useRegistry must be called inside <RegistryProvider>");
  return registry;
}
