import { describe, expect, it } from "vitest";

import { scanDesigns } from "@/git-provider/design-scan";

describe("the designs among the files of a repository", () => {
  it("are the files that claim to be ours, and a broken one says so under its path", () => {
    const scan = scanDesigns([
      {
        path: "kzkt/checkout.design.yaml",
        text: "schema: kzkt/design@1\ntitle: Checkout\nnodes: {}\nedges: {}\n",
      },
      { path: "kzkt/broken.design.yaml", text: "schema: kzkt/design@1\nnodes: 3\n" },
      { path: "figma/button.design.yaml", text: "colour: blue\n" },
    ]);

    expect(scan).toEqual({
      complete: true,
      designs: expect.arrayContaining([
        {
          designPath: "kzkt/checkout.design.yaml",
          designName: "kzkt/checkout",
          title: "Checkout",
          broken: false,
        },
        {
          designPath: "kzkt/broken.design.yaml",
          designName: "kzkt/broken",
          title: "kzkt/broken.design.yaml",
          broken: true,
        },
      ]),
    });
    expect(scan.designs).toHaveLength(2);
  });
});
