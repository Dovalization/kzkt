import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { TYPE_ICON } from "@/components/ui/icons";
import { TYPE_ICON_GEOMETRY } from "@/render/type-icons";
import { ARCHETYPE_ICON, typeIconName } from "@/shared/lib/component-icons";

/**
 * The board and the frame draw the same marks.
 *
 * `shared/lib/component-icons.ts` decides WHICH mark a component type wears and
 * two modules bind that name to something drawable — geometry for Pixi, an
 * element for React. `Record<TypeIconName, …>` already makes a MISSING binding a
 * compile error, so what is left to test is a WRONG one: nothing in the types
 * objects to `"database-zap": Database`, and the symptom would be the Issues
 * panel quietly calling a cache a datastore while the card face beside it does
 * not.
 */

/** `DatabaseZap` is the component for `database-zap`, and `Building2` for `building-2`. */
const kebabOf = (pascalName: string): string =>
  pascalName.replace(/(?<!^)([A-Z]|(?<!\d)\d)/g, "-$1").toLowerCase();

describe("the component icon bindings", () => {
  it("binds every name to the lucide icon of that name", () => {
    Object.entries(TYPE_ICON).forEach(([name, Icon]) => {
      expect(kebabOf(Icon.displayName ?? "")).toBe(name);
    });
  });

  it("gives the frame a mark for everything the board can draw", () => {
    expect([...Object.keys(TYPE_ICON)].sort()).toEqual([...Object.keys(TYPE_ICON_GEOMETRY)].sort());
  });

  it("names a mark for every component in the corpus", () => {
    const components = [...buildComponentRegistry().values()];
    expect(components.length).toBeGreaterThan(0);

    components.forEach((component) => {
      // The registry's `icon` is a free string, so this is the check that a
      // component naming one nobody recognises still falls back to its
      // archetype rather than to nothing.
      const name = typeIconName(component);
      expect(TYPE_ICON[name], `${component.id} has no mark`).toBeDefined();
    });
  });

  it("gives every component in the corpus its own mark, by its icon field", () => {
    const components = [...buildComponentRegistry().values()];
    const names = components.map((component) => typeIconName(component));

    components.forEach((component, index) => {
      expect(names[index], `${component.id}'s icon field names no mark`).toBe(component.icon);
    });
    expect(new Set(names).size).toBe(components.length);
  });

  it("falls back to the archetype when the icon field names nothing", () => {
    const name = typeIconName({ icon: "elasticsearch", archetype: "datastore" });

    expect(name).toBe(ARCHETYPE_ICON.datastore);
  });
});
