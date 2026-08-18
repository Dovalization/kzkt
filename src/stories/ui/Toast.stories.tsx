import { Button } from "@/components/ui/button";
import { toast, Toaster } from "@/components/ui/toast";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The transient notice, and the only component here with no JSX API.
 *
 * `toast` is a module-level manager created once at import — call sites do
 * `toast.add(...)` with no hook and no context, and a single `<Toaster />`
 * mounted at the root renders whatever the manager holds. So a story cannot
 * compose a toast; it has to fire one, which is what the buttons below do.
 *
 * Two details worth knowing before using it. `timeout: 0` disables auto-dismiss
 * AND hides the progress bar, which is what makes a toast readable long enough
 * to look at here. And `ToastAction` renders nothing unless `actionProps` has
 * `children` — an action with only an `onClick` is invisible.
 *
 * The viewport is fixed to the top of the frame and portalled to `body`, so it
 * appears above the preview padding rather than inside it.
 */
const meta = {
  title: "UI/Toast",
  component: Toaster,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <>
        <Toaster />
        <Story />
      </>
    ),
  ],
} satisfies Meta<typeof Toaster>;

export default meta;

type Story = StoryObj<typeof meta>;

const TYPES = ["success", "info", "warning", "error", "loading"] as const;

export const Types: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {TYPES.map((type) => (
        <Button
          key={type}
          variant="outline"
          onClick={() =>
            toast.add({
              title: `Renamed to “Checkout write path”`,
              description: `type: ${type}`,
              type,
              timeout: 0,
            })
          }
        >
          {type}
        </Button>
      ))}
    </div>
  ),
};

/** With an action. The label lives in `actionProps.children`, not in a prop of its own. */
export const WithAnAction: Story = {
  render: () => (
    <Button
      variant="outline"
      onClick={() =>
        toast.add({
          title: "Reverted to position 41",
          description: "The revert is itself an edit, so it can be reverted.",
          type: "info",
          timeout: 0,
          actionProps: { children: "Undo" },
        })
      }
    >
      Show a toast with an action
    </Button>
  ),
};

/**
 * Stacked. The fan-out on hover, the scale of the cards behind, and the hidden
 * text on anything but the front one are all driven by `--toast-index` — none
 * of it is visible with a single toast.
 */
export const Stacked: Story = {
  render: () => (
    <Button
      variant="outline"
      onClick={() => {
        TYPES.forEach((type, index) => {
          toast.add({ title: `Notice ${index + 1}`, description: type, type, timeout: 0 });
        });
      }}
    >
      Show five
    </Button>
  ),
};
