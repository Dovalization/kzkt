/** How long a footer stays open after its last badge goes, so a card on a threshold does not flutter. */
export const FOOTER_HOLD_MS = 300;

export interface FooterHold {
  /** Give the nodes that carry a badge now. A node that lost its last one stays open for the hold. */
  recordNodesWithBadges: (withBadges: ReadonlySet<string>) => void;
  stop: () => void;
}

const isSameSet = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
  left.size === right.size && [...left].every((id) => right.has(id));

/**
 * Which footers are open, decided once for the pointer and the painter.
 *
 * The hold needs a clock, and neither `pickAt` nor `render/` may read one, so it lives
 * here and both read the set it publishes.
 */
export const createFooterHold = (onChange: (open: ReadonlySet<string>) => void): FooterHold => {
  const held: { open: ReadonlySet<string>; withBadges: ReadonlySet<string> } = {
    open: new Set(),
    withBadges: new Set(),
  };
  const closing = new Map<string, ReturnType<typeof setTimeout>>();

  const publish = () => {
    const next = new Set([...held.withBadges, ...closing.keys()]);
    if (isSameSet(next, held.open)) return;
    held.open = next;
    onChange(next);
  };

  return {
    recordNodesWithBadges: (withBadges) => {
      held.withBadges = withBadges;
      withBadges.forEach((id) => {
        clearTimeout(closing.get(id));
        closing.delete(id);
      });
      [...held.open]
        .filter((id) => !withBadges.has(id) && !closing.has(id))
        .forEach((id) => {
          closing.set(
            id,
            setTimeout(() => {
              closing.delete(id);
              publish();
            }, FOOTER_HOLD_MS),
          );
        });
      publish();
    },
    stop: () => {
      closing.forEach((timer) => clearTimeout(timer));
      closing.clear();
    },
  };
};
