/** What a text is to the importers: a manifest set, a trace export or a design file. */
export type ImportSource = "kubernetes" | "otel" | "design";

/** The `schema:` line of a design file, of this format or of the one before it. */
const DESIGN_SCHEMA_LINE = /^schema:\s*(?:kzkt|sdc)\/design@/m;

/** A design file that lost its `schema:` line still has its nodes, and no manifest has that key. */
const isDesignWithoutSchema = (text: string): boolean =>
  /^nodes:/m.test(text) && !/^(?:kind|apiVersion):/m.test(text);

/**
 * The kind of a text, by what is in it: a design file states its schema, and a trace export is
 * JSON with `resourceSpans`. All else is read as manifests, whose parser says what it found.
 */
export const readImportSource = (text: string): ImportSource => {
  if (DESIGN_SCHEMA_LINE.test(text) || isDesignWithoutSchema(text)) return "design";
  if (text.trimStart().startsWith("{") && text.includes('"resourceSpans"')) return "otel";
  return "kubernetes";
};
