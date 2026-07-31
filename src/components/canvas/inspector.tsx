/**
 * Selection-driven, never node-driven, and never a modal — a popup over the
 * canvas is disqualifying in a simulator, because the reason to touch a
 * parameter is to watch what it does to everything else.
 *
 * Empty until there is a selection model. Nodes, edges and containers will
 * all render here with different contents; edges matter most, since the
 * failure model lives on them.
 */
export function Inspector() {
  return (
    <div className="p-4">
      <p className="text-[13px] tracking-wide text-muted-foreground">Nothing selected</p>
    </div>
  );
}
