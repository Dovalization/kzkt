import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TextWithArrows } from "@/components/ui/arrow-to";

const renderInButton = (text: string) =>
  render(
    <button type="button">
      <TextWithArrows text={text} />
    </button>,
  );

describe("an arrow on screen", () => {
  it("is Lucide's arrow, not the character, and a screen reader hears to", () => {
    renderInButton("Checkout API → Orders");

    const button = screen.getByRole("button", { name: "Checkout API to Orders" });
    expect(button).not.toHaveTextContent("→");
    expect(button.querySelectorAll("svg.lucide-arrow-right")).toHaveLength(1);
  });

  it("draws each arrow of a line, as a figure that moved", () => {
    renderInButton("Orders ×2 → ×3, p99 40ms → 25ms");

    const button = screen.getByRole("button", { name: "Orders ×2 to ×3, p99 40ms to 25ms" });
    expect(button.querySelectorAll("svg")).toHaveLength(2);
  });

  it("leaves a text with no arrow as it is", () => {
    renderInButton("renamed the design");

    expect(screen.getByRole("button", { name: "renamed the design" })).toBeVisible();
  });
});
