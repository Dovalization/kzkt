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
    <aside className="inspector">
      <p className="inspector__empty">Nothing selected</p>
    </aside>
  );
}
