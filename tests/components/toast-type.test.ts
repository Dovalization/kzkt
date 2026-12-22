import { describe, expect, it, vi } from "vitest";

import { toast } from "@/components/ui/toast";

describe("a message", () => {
  it("does not go without its type", () => {
    const add = vi.spyOn(toast, "add").mockReturnValue("toast-id");

    // The check is the type: this line fails the type check the day it starts to compile.
    // @ts-expect-error -- a message states its type, which gives it its icon
    toast.add({ title: "Could not commit" });

    expect(add).toHaveBeenCalledOnce();
  });
});
