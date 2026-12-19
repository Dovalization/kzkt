import { describe, expect, it } from "vitest";

import config, { findPrebundledSpecifiers, listPrebundledSpecifiers } from "../vitest.config";

describe("the dependencies the stories project optimises before its first test", () => {
  it("finds a value import of a @base-ui/react subpath, however the statement is written", () => {
    const sources = [
      'import { Switch } from "@base-ui/react/switch";',
      'import {\n  Tabs,\n  type TabsRootProps,\n} from "@base-ui/react/tabs";',
      'export { Dialog } from "@base-ui/react/dialog";',
      'const loadGit = () => import("isomorphic-git/http/web");',
    ];

    expect(findPrebundledSpecifiers(sources)).toEqual([
      "@base-ui/react/dialog",
      "@base-ui/react/switch",
      "@base-ui/react/tabs",
      "isomorphic-git/http/web",
    ]);
  });

  it("leaves out a type-only import, which has no module to optimise", () => {
    const sources = [
      'import type { BaseUIEvent } from "@base-ui/react/types";',
      'import type {\n  AccordionRootProps,\n} from "@base-ui/react/accordion";',
    ];

    expect(findPrebundledSpecifiers(sources)).toEqual([]);
  });

  it("lists each specifier once, and leaves out a package nobody lazily meets", () => {
    const sources = [
      'import { Tabs } from "@base-ui/react/tabs";',
      'import { TabsList } from "@base-ui/react/tabs";',
      'import { clsx } from "clsx";',
    ];

    expect(findPrebundledSpecifiers(sources)).toEqual(["@base-ui/react/tabs"]);
  });

  it("reads the app's own source, so a subpath it imports is on the list without an edit", () => {
    const specifiers = listPrebundledSpecifiers();

    expect(specifiers).toContain("@base-ui/react/dialog");
    expect(specifiers).toContain("isomorphic-git/http/web");
    expect(specifiers).not.toContain("@base-ui/react/types");
  });

  it("is what the stories project hands to Vite", () => {
    const storiesProject = config.test?.projects?.find(
      (project) =>
        typeof project === "object" && "test" in project && project.test?.name === "stories",
    );
    const included =
      typeof storiesProject === "object" && "optimizeDeps" in storiesProject
        ? storiesProject.optimizeDeps?.include
        : undefined;

    expect(included).toEqual(listPrebundledSpecifiers());
  });
});
