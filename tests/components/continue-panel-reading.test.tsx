import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ContinuePanel } from "@/components/menu/continue-panel";
import { SHARED_STORE } from "@/workspace/local-store";

vi.mock("@/components/workspace/use-recent-designs", () => ({
  useRecentDesigns: () => ({ kind: "reading" }),
  toOpenedKey: () => "",
}));

describe("ContinuePanel while it reads the disk", () => {
  it("is a busy status with a name, which a plain block may not carry", () => {
    render(<ContinuePanel stores={[SHARED_STORE]} allDesignsHref="/designs" />);

    const reading = screen.getByRole("status", { name: "Reading recent designs" });
    expect(reading).toHaveAttribute("aria-busy", "true");
  });
});
