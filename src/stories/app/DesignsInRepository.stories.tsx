import { expect } from "storybook/test";

import { DesignsInRepository } from "@/components/git-provider/designs-in-repository";

import type { RepositoryScan } from "@/git-provider/design-scan";
import type { Repository } from "@/git-provider/repository";
import type { DesignStanding } from "@/workspace/storage/listed-designs";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The designs found in one repository, and the two things this list has to be
 * honest about.
 *
 * **Truncation is not an error.** The designs found are real; a truncated tree
 * means the list is a floor rather than a count, and rendering it as a failure
 * would tell somebody their repository is broken when the provider simply
 * stopped walking.
 *
 * **A broken design is not a missing one.** Somebody else's `*.design.yaml` never
 * appears — `discover.ts` decides by the `schema:` line and skips what is not
 * ours in silence. A file that CLAIMS to be ours and then does not parse is
 * listed and says so, because that one is somebody's mistake to fix.
 */
const meta = {
  title: "App/DesignsInRepository",
  component: DesignsInRepository,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-[560px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DesignsInRepository>;

export default meta;

type Story = StoryObj<typeof meta>;

const REPOSITORY: Repository = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/platform",
};

const scan = (over: Partial<RepositoryScan> = {}): RepositoryScan => ({
  complete: true,
  designs: [
    {
      designPath: "checkout-write-path.design.yaml",
      designName: "checkout-write-path",
      title: "Checkout write path",
      broken: false,
    },
    {
      designPath: "systems/ingest.design.yaml",
      designName: "systems/ingest",
      title: "Ingest fan-out",
      broken: false,
    },
  ],
  ...over,
});

const AT_PROVIDER: DesignStanding = {
  work: undefined,
  place: "at-provider",
  branch: undefined,
  openOn: undefined,
};

export const Default: Story = { args: { scan: scan(), repository: REPOSITORY } };

/** Each way in which a design here is not as the provider has it. One with no mark is. */
export const WithWorkHere: Story = {
  args: {
    repository: REPOSITORY,
    scan: scan({
      designs: ["checkout", "ingest", "orders", "refunds", "sale-prep", "search"].map((name) => ({
        designPath: `${name}.design.yaml`,
        designName: name,
        title: name,
        broken: false,
      })),
    }),
    standings: new Map<string, DesignStanding>([
      ["ingest.design.yaml", { ...AT_PROVIDER, work: "uncommitted" }],
      ["orders.design.yaml", { ...AT_PROVIDER, work: "not-pushed" }],
      ["refunds.design.yaml", { ...AT_PROVIDER, work: "uncommitted", place: "only-here" }],
      ["sale-prep.design.yaml", { ...AT_PROVIDER, branch: "sale", openOn: "sale" }],
      ["search.design.yaml", { ...AT_PROVIDER, work: "not-pushed", place: "deleted-at-provider" }],
    ]),
  },
  play: async ({ canvas }) => {
    for (const mark of [
      "Uncommitted",
      "Only in this browser",
      "sale",
      "Deleted in the repository",
    ]) {
      await expect(canvas.getByText(mark)).toBeVisible();
    }
    await expect(canvas.getAllByText("Not pushed")).toHaveLength(2);
    await expect(canvas.getByRole("link", { name: /sale-prep/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/\?branch=sale$/),
    );
  },
};

/**
 * A repository with no designs in it, which is most repositories.
 *
 * Says what KZKT looked for, because "no designs here" without that is a dead
 * end — somebody who expected one needs to know the answer is a schema line and
 * not a folder convention.
 */
export const Empty: Story = {
  args: { scan: { designs: [], complete: true }, repository: REPOSITORY },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/kzkt\/design@1/)).toBeVisible();
  },
};

/**
 * A file that claims to be ours and does not parse.
 *
 * Not a link, because there is nothing to open — and the PATH is the row's
 * content rather than a title, since the path is what somebody needs in order
 * to go and fix it.
 */
export const BrokenDesign: Story = {
  args: {
    scan: scan({
      designs: [
        ...scan().designs,
        {
          designPath: "systems/legacy.design.yaml",
          designName: "systems/legacy",
          title: "systems/legacy.design.yaml",
          broken: true,
        },
      ],
    }),
    repository: REPOSITORY,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/claims to be a kzkt design/i)).toBeVisible();

    // Two openable designs and three rows: the broken one is listed and is not
    // a link, which is the whole distinction.
    expect(canvas.getAllByRole("link")).toHaveLength(2);
  },
};

/**
 * The provider stopped listing. The count is a floor.
 */
export const Truncated: Story = {
  args: { scan: scan({ complete: false }), repository: REPOSITORY },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/there may be more/i)).toBeVisible();
    // The designs it did find are still listed and still openable — truncation
    // is not a failure state.
    expect(canvas.getAllByRole("link")).toHaveLength(2);
  },
};
