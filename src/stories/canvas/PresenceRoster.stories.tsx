import { useEffect } from "react";

import { expect, waitFor } from "storybook/test";

import { PresenceRoster } from "@/components/canvas/presence-roster";
import { useRealtimeStore } from "@/components/canvas/realtime-provider";

import { canvasHarness, designScene } from "./harness";

import type { Participant } from "@/realtime/message";
import type { RealtimeStatus } from "@/realtime/store";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * Who else is in the room, and what to say when the room cannot be reached.
 *
 * Two things about it are deliberate and easy to mistake for gaps. It renders
 * NOTHING when you are alone, rather than an empty slot that would shift the
 * header's contents the moment somebody arrived. And a connection warning
 * REPLACES the roster rather than sitting beside it — the roster is empty in
 * those states anyway, and the sentence that matters is that your edits are
 * still being saved, which is true: autosave is a Server Action and has nothing
 * to do with the socket.
 *
 * `name` and `image` are absent below `editor`, so a viewer sees anonymous
 * marks. `connectionId` is always present because cursors have to be told
 * apart even when the people cannot be named — which is also why one person
 * with two tabs is two connections and one roster entry.
 */
const meta = {
  title: "Canvas/PresenceRoster",
  component: PresenceRoster,
  tags: ["autodocs"],
  args: { selfUserId: "u_self" },
} satisfies Meta<typeof PresenceRoster>;

export default meta;

type Story = StoryObj<typeof meta>;

function Seed({
  participants,
  status,
  children,
}: {
  participants: Participant[];
  status: RealtimeStatus;
  children: ReactNode;
}) {
  const store = useRealtimeStore();

  /*
   * Held, not merely set.
   *
   * A design scene opens a real socket, and in Storybook it fails — `onclose`
   * calls `clearPresenceAndLocks()`, which wipes participants and moves the
   * status to `reconnecting`. Seeding once loses that race whatever the timing:
   * React runs child effects before parent ones, so a plain effect here lands
   * before the provider has even connected, and the failure arrives later
   * still.
   *
   * Subscribing and re-applying is indifferent to when the socket gives up.
   * It terminates because the comparison is by reference — once the store holds
   * these exact objects, the listener stops writing.
   *
   * **The test suite does not prove this line is needed, and a human looking at
   * the story does.** The assertion below resolves in about a second; the
   * socket takes several to exhaust its retry ramp, so removing the
   * subscription still passes. Opening the story and watching it is what shows
   * the roster emptying — which is the case Storybook exists for.
   *
   * Stubbing `globalThis.WebSocket` was the other option and is worse: it
   * leaks across a page that runs every story in sequence, and it makes the
   * story depend on a fake rather than on the store's real behaviour.
   */
  useEffect(() => {
    if (!store) return;

    const apply = () => {
      const state = store.getState();
      if (state.participants !== participants || state.status !== status) {
        store.setState({ participants, status });
      }
    };

    apply();
    return store.subscribe(apply);
  }, [store, participants, status]);

  return children;
}

const room = (participants: Participant[], status: RealtimeStatus = "open") => {
  const InRoom = (Story: () => ReactNode) => (
    <Seed participants={participants} status={status}>
      <div className="flex justify-end p-4">
        <Story />
      </div>
    </Seed>
  );

  return InRoom;
};

const person = (id: string, name: string | null, role: Participant["role"]): Participant => ({
  connectionId: `conn_${id}`,
  userId: `u_${id}`,
  name,
  image: null,
  role,
});

/** Two other people, named — which means the reader is an editor or the owner. */
export const Named: Story = {
  play: async () => {
    /*
     * This component renders nothing when the room is empty, so mounting it
     * proves nothing on its own — the initials are the proof the seed took.
     *
     * `avatar-fallback` rather than `avatar`: each face is rendered THROUGH a
     * tooltip trigger, and `useRender` merges the two so the outer element
     * carries `tooltip-trigger` instead. The fallback is the one slot that
     * survives that merge.
     */
    await waitFor(() => {
      expect(document.querySelector('[data-slot="avatar-fallback"]')).not.toBeNull();
    });
  },
  decorators: [
    room([person("ada", "Ada Lovelace", "editor"), person("kris", "Kris Nova", "viewer")]),
    canvasHarness({ scene: designScene() }),
  ],
};

/** More than the row shows, so the overflow count carries the rest. */
export const Overflowing: Story = {
  play: async () => {
    /*
     * This component renders nothing when the room is empty, so mounting it
     * proves nothing on its own — the initials are the proof the seed took.
     *
     * `avatar-fallback` rather than `avatar`: each face is rendered THROUGH a
     * tooltip trigger, and `useRender` merges the two so the outer element
     * carries `tooltip-trigger` instead. The fallback is the one slot that
     * survives that merge.
     */
    await waitFor(() => {
      expect(document.querySelector('[data-slot="avatar-fallback"]')).not.toBeNull();
    });
  },
  decorators: [
    room([
      person("ada", "Ada Lovelace", "editor"),
      person("kris", "Kris Nova", "viewer"),
      person("bob", "Bob Vance", "viewer"),
      person("dana", "Dana Scully", "editor"),
      person("eve", "Eve Polastri", "viewer"),
      person("frank", "Frank Abagnale", "viewer"),
    ]),
    canvasHarness({ scene: designScene() }),
  ],
};

/** Redacted: below `editor` nobody is named, and colour is all a viewer gets. */
export const Anonymous: Story = {
  play: async () => {
    /*
     * This component renders nothing when the room is empty, so mounting it
     * proves nothing on its own — the initials are the proof the seed took.
     *
     * `avatar-fallback` rather than `avatar`: each face is rendered THROUGH a
     * tooltip trigger, and `useRender` merges the two so the outer element
     * carries `tooltip-trigger` instead. The fallback is the one slot that
     * survives that merge.
     */
    await waitFor(() => {
      expect(document.querySelector('[data-slot="avatar-fallback"]')).not.toBeNull();
    });
  },
  decorators: [
    room([person("one", null, "viewer"), person("two", null, "viewer")]),
    canvasHarness({ scene: designScene() }),
  ],
};

/** Alone. Renders nothing rather than an empty slot that would shift the header. */
export const Alone: Story = {
  play: async () => {
    // Absence is the assertion: an empty slot would shift the header the
    // moment somebody arrived, so there is deliberately no slot.
    expect(document.querySelector('[data-slot="avatar-fallback"]')).toBeNull();
  },
  decorators: [room([]), canvasHarness({ scene: designScene() })],
};

/** The socket dropped — the warning replaces the roster and says saving is fine. */
export const Reconnecting: Story = {
  decorators: [
    room([person("ada", "Ada Lovelace", "editor")], "reconnecting"),
    canvasHarness({ scene: designScene() }),
  ],
};
