import { Input as InputPrimitive } from "@base-ui/react/input";

import type { ChangeEvent, ComponentProps, KeyboardEvent } from "react";

type NumberInputProps = Omit<ComponentProps<"input">, "type">;

const TYPED_CHARACTERS = /^[0-9.,+\-eE]*$/;

const countDecimals = (figure: number): number => figure.toString().split(".")[1]?.length ?? 0;

/**
 * A number field that reads and shows a point in every browser.
 *
 * `<input type="number">` draws its value with the decimal separator of the browser, so a user
 * with a Portuguese browser saw "0,125" in a field beside a figure that read "0.125" (A87), and
 * `lang` on the page does not change that. A text field with the same role shows what the app
 * gives it. A typed comma becomes a point, and a typed letter is refused, as in the native field.
 * ArrowUp and ArrowDown step by `step`, as in the native field. The spin buttons and the wheel are gone.
 */
export function NumberInput({
  min: minAttribute,
  max: maxAttribute,
  step: stepAttribute = 1,
  onChange,
  onKeyDown,
  value,
  ...props
}: NumberInputProps) {
  const min = minAttribute === undefined ? undefined : Number(minAttribute);
  const max = maxAttribute === undefined ? undefined : Number(maxAttribute);
  const stepSize = stepAttribute === "any" ? 1 : Number(stepAttribute);
  const parsed = Number(value);
  const hasNumber = value !== undefined && value !== "" && !Number.isNaN(parsed);
  const valueNow = hasNumber ? parsed : undefined;

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const typed = event.target.value;
    if (!TYPED_CHARACTERS.test(typed)) return;
    event.target.value = typed.replace(",", ".");
    onChange?.(event);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;

    event.preventDefault();
    const direction = event.key === "ArrowUp" ? 1 : -1;
    const stepped = (valueNow ?? min ?? 0) + direction * stepSize;
    const bounded = Math.min(Math.max(stepped, min ?? -Infinity), max ?? Infinity);
    const decimals = Math.max(countDecimals(stepSize), countDecimals(valueNow ?? 0));
    const text = String(Number(bounded.toFixed(decimals)));

    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setNativeValue?.call(event.currentTarget, text);
    event.currentTarget.dispatchEvent(new Event("input", { bubbles: true }));
  };

  return (
    <InputPrimitive
      type="text"
      inputMode="decimal"
      role="spinbutton"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={valueNow}
      value={value}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      {...props}
    />
  );
}
