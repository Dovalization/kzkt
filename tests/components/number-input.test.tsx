import { useState } from "react";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Input } from "@/components/ui/input";

function DecimalField({
  initial = "",
  min = 0,
  max,
  step = 0.05,
}: {
  initial?: string;
  min?: number;
  max?: number;
  step?: number | "any";
}) {
  const [text, setText] = useState(initial);

  return (
    <Input
      type="number"
      aria-label="Rate"
      min={min}
      max={max}
      step={step}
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
    render(<DecimalField initial="0.9" max={1} />);

    field().focus();
    await user.keyboard("{ArrowUp}");
    expect(field()).toHaveValue("0.95");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(field()).toHaveValue("1");
    await user.keyboard("{ArrowDown}");
    expect(field()).toHaveValue("0.95");
  });

  it("loses the spaces around a pasted figure", async () => {
    const user = userEvent.setup();
    render(<DecimalField />);

    await user.click(field());
    await user.paste(" 0,5 \n");

    expect(field()).toHaveValue("0.5");
  });

  it("steps to the next value on the grid of the step, as the native field does", async () => {
    const user = userEvent.setup();
    render(<DecimalField initial="12" step={100} />);

    field().focus();
    await user.keyboard("{ArrowUp}");
    expect(field()).toHaveValue("100");
    await user.keyboard("{ArrowUp}");
    expect(field()).toHaveValue("200");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(field()).toHaveValue("0");
  });

  it("counts the grid from the minimum, and goes to the minimum from empty", async () => {
    const user = userEvent.setup();
    render(<DecimalField min={1} max={50} step={1} />);

    field().focus();
    await user.keyboard("{ArrowUp}");

    expect(field()).toHaveValue("1");
  });

  it("adds one with step any, off the grid", async () => {
    const user = userEvent.setup();
    render(<DecimalField initial="2.5" step="any" />);

    field().focus();
    await user.keyboard("{ArrowUp}");

    expect(field()).toHaveValue("3.5");
  });
});
