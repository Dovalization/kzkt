import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PanelCard, PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";

const icon = <svg aria-label="status" />;

describe("a floating panel's title bar", () => {
  it("shows the icon of its tone before the title", () => {
    render(
      <PanelCard>
        <PanelCardHeader tone="status-saturated" icon={icon}>
          <PanelCardTitle>Errors</PanelCardTitle>
        </PanelCardHeader>
      </PanelCard>,
    );

    expect(screen.getByLabelText("status").nextSibling).toHaveTextContent("Errors");
  });

  it("does not take a tone without an icon", () => {
    // The check is the type: this line fails the type check the day it starts to compile.
    // @ts-expect-error -- a tone needs the icon of its status
    render(<PanelCardHeader tone="status-saturated">Errors</PanelCardHeader>);

    expect(screen.getByText("Errors")).toBeInTheDocument();
  });
});
