import { useEffect, useState } from "react";

const isCut = (element: Element): boolean =>
  element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight;

/**
 * Whether an element, or a part of it that truncates, holds more than it shows. It is measured
 * again when the element changes size.
 */
export const useIsCut = <Element extends HTMLElement>(
  text: string,
): [(element: Element | null) => void, boolean] => {
  const [element, setElement] = useState<Element | null>(null);
  const [isShort, setShort] = useState(false);

  useEffect(() => {
    if (!element) return;
    const readSize = (): void => {
      setShort([element, ...element.querySelectorAll(".truncate")].some(isCut));
    };
    const observer = new ResizeObserver(readSize);
    observer.observe(element);
    readSize();
    return () => {
      observer.disconnect();
    };
  }, [element, text]);

  return [setElement, isShort];
};
