import { Database, PanelsTopLeft, Server, Target } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
} from "@/components/ui/sidebar";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { CSSProperties } from "react";

/**
 * The panel shell the inspector is built on.
 *
 * Worth knowing before reaching for it, because two of its defaults are traps
 * in a story and one is a trap in the app.
 *
 * `collapsible="none"` is the only branch that lays out plainly. The default —
 * `offcanvas` or `icon` — is `fixed inset-y-0 h-svh`, so it fixes to the
 * VIEWPORT rather than to whatever contains it, and `hidden md:block` means it
 * vanishes below 768px. The app uses `variant="floating"` inside a `relative`
 * cell for exactly that reason, which is what these stories reproduce.
 *
 * The third: `SidebarProvider` writes a `sidebar_state` cookie and registers a
 * global Cmd/Ctrl+B listener that calls `preventDefault`. Mounted here, it
 * takes that shortcut for the whole page.
 */
const meta = {
  title: "UI/Sidebar",
  component: Sidebar,
  tags: ["autodocs"],
} satisfies Meta<typeof Sidebar>;

export default meta;

type Story = StoryObj<typeof meta>;

const NAV = [
  { label: "Designs", icon: PanelsTopLeft, badge: "12" },
  { label: "Scenarios", icon: Target, badge: "3" },
  { label: "Components", icon: Server, badge: undefined },
  { label: "Registry", icon: Database, badge: undefined },
];

/** The app's own arrangement: floating, inside a sized relative cell. */
export const Default: Story = {
  render: () => (
    <SidebarProvider className="min-h-0" style={{ "--sidebar-width": "15rem" } as CSSProperties}>
      <div className="relative flex h-[420px] w-full overflow-hidden rounded-lg border border-border">
        <Sidebar variant="floating" collapsible="offcanvas" className="absolute h-full">
          <SidebarHeader className="px-2 py-1.5 text-sm font-medium">KZKT</SidebarHeader>
          <SidebarSeparator />
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Library</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {NAV.map(({ label, icon: Icon, badge }, index) => (
                    <SidebarMenuItem key={label}>
                      <SidebarMenuButton isActive={index === 0}>
                        <Icon aria-hidden />
                        <span>{label}</span>
                      </SidebarMenuButton>
                      {badge && <SidebarMenuBadge>{badge}</SidebarMenuBadge>}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="px-2 py-1.5 text-xs text-muted-foreground">
            Signed in
          </SidebarFooter>
        </Sidebar>
        <SidebarInset className="p-4 text-sm text-muted-foreground">
          The board goes here.
        </SidebarInset>
      </div>
    </SidebarProvider>
  ),
};

/**
 * The menu button's own variants — the only `cva` in the file.
 *
 * `collapsible="none"` here on purpose: this story is about the button, and
 * the floating branch would put the panel over the page rather than in the
 * frame around it.
 */
export const MenuButtonVariants: Story = {
  render: () => (
    <SidebarProvider className="min-h-0" style={{ "--sidebar-width": "17rem" } as CSSProperties}>
      <Sidebar collapsible="none" className="h-[360px] rounded-lg border border-border">
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>size</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {(["sm", "default", "lg"] as const).map((size) => (
                  <SidebarMenuItem key={size}>
                    <SidebarMenuButton size={size}>
                      <Server aria-hidden />
                      <span>{size}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupLabel>variant</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {(["default", "outline"] as const).map((variant) => (
                  <SidebarMenuItem key={variant}>
                    <SidebarMenuButton variant={variant}>
                      <Database aria-hidden />
                      <span>{variant}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          <SidebarGroup>
            <SidebarGroupLabel>state</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive>
                    <Target aria-hidden />
                    <span>active</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
    </SidebarProvider>
  ),
};

/** Collapsed to icons, where the labels drop and the tooltips become the labels. */
export const IconOnly: Story = {
  render: () => (
    <SidebarProvider defaultOpen={false} className="min-h-0">
      <div className="relative flex h-[360px] w-full overflow-hidden rounded-lg border border-border">
        <Sidebar variant="floating" collapsible="icon" className="absolute h-full">
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {NAV.map(({ label, icon: Icon }) => (
                    <SidebarMenuItem key={label}>
                      <SidebarMenuButton tooltip={label}>
                        <Icon aria-hidden />
                        <span>{label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
      </div>
    </SidebarProvider>
  ),
};
