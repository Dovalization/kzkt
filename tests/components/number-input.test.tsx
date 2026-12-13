import { useState } from "react";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Input } from "@/components/ui/input";

function DecimalField({ initial = "" }: { initial?: string }) {
  const [text, setText] = useState(initial);

  return (
    <Input
      type="number"
      aria-label="Rate"
      min={0}
      max={1}
      step={0.05}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
    />
  );
}

const field = () => screen.getByRole("spinbutton", { name: "Rate" });

describe("a number field reads and shows a point, whatever the browser locale (A87)", () => {
  it("reads a typed comma as a point", async () => {
    const user = userEvent.setup();
    render(<DecimalField />);

    await user.type(field(), "0,125");

    expect(field()).toHaveValue("0.125");
  });

  it("keeps a typed point as it is, and a figure with a point shows it", async () => {
    const user = userEvent.setup();
    render(<DecimalField initial="0.0005" />);

    expect(field()).toHaveValue("0.0005");
    await user.clear(field());
    await user.type(field(), "0.5");

    expect(field()).toHaveValue("0.5");
  });

  it("refuses a letter, as the native field does", async () => {
    const user = userEvent.setup();
    render(<DecimalField />);

    await user.type(field(), "1a2");

    expect(field()).toHaveValue("12");
  });

  it("steps with the arrow keys by the step, inside the limits", async () => {
    const user = userEvent.setup();
    render(<DecimalField initial="0.9" />);

    field().focus();
    await user.keyboard("{ArrowUp}");
    expect(field()).toHaveValue("0.95");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(field()).toHaveValue("1");
    await user.keyboard("{ArrowDown}");
    expect(field()).toHaveValue("0.95");
  });
});
