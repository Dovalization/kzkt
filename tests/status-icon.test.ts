import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NodeStatus } from "kzkt/primitives";
import { Severity } from "kzkt/registry/rule";
import { describe, expect, it } from "vitest";

import { StatusIcon } from "@/components/canvas/status-icon";
import { BY_STATUS, getFindingIcon } from "@/render/type-icons";

const markupFor = (status: NodeStatus): string =>
  renderToStaticMarkup(createElement(StatusIcon, { status }));

describe("the frame's status icon", () => {
  it.each(NodeStatus.options.filter((status) => BY_STATUS[status] !== undefined))(
    "is the board's badge for %s",
    (status) => {
      expect(markupFor(status)).toContain(`lucide-${BY_STATUS[status]?.name ?? ""}`);
    },
  );

  const sameAsTheDisc = Severity.options.filter((severity) => severity !== "warn");

  it.each(sameAsTheDisc)("is the board's disc for a %s", (severity) => {
    const markup = renderToStaticMarkup(createElement(StatusIcon, { severity }));

    expect(markup).toContain(`lucide-${getFindingIcon(severity).name}`);
  });

  it("is a triangle for a warning, where the disc draws only the mark", () => {
    const markup = renderToStaticMarkup(createElement(StatusIcon, { severity: "warn" }));

    expect(markup).toContain("lucide-triangle-alert");
    expect(getFindingIcon("warn").name).toBe("warning-mark");
  });

  it("is nothing for a status the board gives no badge", () => {
    const unbadged = NodeStatus.options.filter((status) => BY_STATUS[status] === undefined);

    expect(unbadged.map(markupFor)).toEqual(unbadged.map(() => ""));
  });
});
