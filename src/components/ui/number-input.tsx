"use client";

import { useState } from "react";

import { Input as InputPrimitive } from "@base-ui/react/input";

import type { ChangeEvent, ComponentProps, FocusEvent, KeyboardEvent } from "react";

type NumberInputProps = Omit<ComponentProps<"input">, "type">;

const TYPED_CHARACTERS = /^[0-9.,+\-eE]*$/;

const DIGIT_GROUP = /^[0-9]{3}$/;
const WHOLE_NUMBER = /^[+-]?[0-9]+$/;
const NON_ZERO_DIGIT = /[1-9]/;

/**
 * The figure a typed text means, as text a caller can parse, or `undefined` while it means none
 * yet. A comma followed by exactly three digits, after a whole number that is not zero, groups
 * thousands: "10,000" is 10000 and "1,234" is 1234. Any other single comma is the decimal point:
 * "1,5" is 1.5 and "0,125" is 0.125. A text that ends in a comma is not read.
 */
const readTypedFigure = (typed: string): string | undefined => {
  if (!typed.includes(",")) return typed;
  if (typed.endsWith(",")) return undefined;

  const [whole = "", ...afterCommas] = typed.split(",");
  const isGrouped =
    WHOLE_NUMBER.test(whole) &&
    NON_ZERO_DIGIT.test(whole) &&
    afterCommas.every((group) => DIGIT_GROUP.test(group));
  if (isGrouped) return [whole, ...afterCommas].join("");
  if (afterCommas.length === 1) return `${whole}.${afterCommas.join("")}`;
  return undefined;
};

/** A point and a comma together are refused, as a letter is: the comma's meaning is unknown. */
const isRefused = (typed: string): boolean =>
  !TYPED_CHARACTERS.test(typed) || (typed.includes(".") && typed.includes(","));

const countDecimals = (figure: number): number => figure.toString().split(".")[1]?.length ?? 0;

const GRID_TOLERANCE_DECIMALS = 9;

/** The next value on the grid `gridStart + k × step` past `current`, as the native field steps. */
function findNextGridValue(
  current: number,
  direction: 1 | -1,
  step: number,
  gridStart: number,
): number {
  const stepsFromStart = Number(((current - gridStart) / step).toFixed(GRID_TOLERANCE_DECIMALS));
  const nextStepCount =
    direction === 1 ? Math.floor(stepsFromStart) + 1 : Math.ceil(stepsFromStart) - 1;
  return gridStart + nextStepCount * step;
}

/**
 * A number field that reads and shows a point in every browser.
 *
 * `<input type="number">` draws its value with the decimal separator of the browser, so a user
 * with a Portuguese browser saw "0,125" in a field beside a figure that read "0.125" (A87), and
 * `lang` on the page does not change that. A text field with the same role shows what the app
 * gives it. The caller gets the figure that `readTypedFigure` reads, with a point, and the field
 * shows the text as typed until it loses focus, so a comma that groups thousands survives the
 * keys before its third digit. A typed letter is refused, as in the native field, and so is a
 * point beside a comma. A paste loses its surrounding spaces. ArrowUp and ArrowDown move to the next value on the grid of
 * `step`, counted from `min`, and stay inside `min` and `max`, as in the native field. The spin
 * buttons and the wheel are gone.
 */
export function NumberInput({
  min: minAttribute,
  max: maxAttribute,
  step: stepAttribute = 1,
  onChange,
  onKeyDown,
  onBlur,
  value,
  ...props
}: NumberInputProps) {
  const callerText = value === undefined ? "" : String(value);
  const [typed, setTyped] = useState<{ text: string; callerText: string }>();
  const shownText = typed?.callerText === callerText ? typed.text : value;

  const min = minAttribute === undefined ? undefined : Number(minAttribute);
  const max = maxAttribute === undefined ? undefined : Number(maxAttribute);
  const hasStepGrid = stepAttribute !== "any";
  const stepSize = hasStepGrid ? Number(stepAttribute) : 1;
  const parsed = Number(value);
  const hasNumber = value !== undefined && value !== "" && !Number.isNaN(parsed);
  const valueNow = hasNumber ? parsed : undefined;

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const text = event.target.value.trim();
    if (isRefused(text)) return;

    const figure = readTypedFigure(text);
    setTyped({ text, callerText: figure ?? callerText });
    if (figure === undefined) return;

    event.target.value = figure;
    onChange?.(event);
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>): void => {
    setTyped(undefined);
    onBlur?.(event);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;

    event.preventDefault();
    const direction = event.key === "ArrowUp" ? 1 : -1;
    const current = valueNow ?? 0;
    const stepped = hasStepGrid
      ? findNextGridValue(current, direction, stepSize, min ?? 0)
      : current + direction * stepSize;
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
      value={shownText}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      {...props}
    />
  );
}
