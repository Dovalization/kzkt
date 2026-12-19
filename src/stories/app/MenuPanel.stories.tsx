import Link from "next/link";

import { FilePlus } from "lucide-react";
import { expect } from "storybook/test";

import { MenuPanel } from "@/components/menu/menu-panel";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * One block of the menu. The three blocks of the page are this shape, which is what makes them
 * read as three things of one kind.
 */
const meta = {
  title: "App/MenuPanel",
  component: MenuPanel,
  tags: ["autodocs"],
} satisfies Meta<typeof MenuPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithABody: Story = {
  args: {
    icon: FilePlus,
    title: "Start",
    helper: "A blank board, or bring something you already have.",
    children: <p className="px-4 py-3 text-sm">The body of the panel.</p>,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Start" })).toBeVisible();
    await expect(
      canvas.getByText("A blank board, or bring something you already have."),
    ).toBeVisible();
    await expect(canvas.getByText("The body of the panel.")).toBeVisible();
  },
};

/** A control of the panel as a whole sits right of the title. */
export const WithAnAction: Story = {
  args: {
    ...WithABody.args,
    actions: <Link href="/designs">All designs</Link>,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "All designs" })).toBeVisible();
  },
};
