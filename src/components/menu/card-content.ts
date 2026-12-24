import type { Design } from "kzkt/design/design";

export interface CardContent {
  /** The title the file gives, or the file's own name when it gives none or cannot be read. */
  title: string;
  description: string | undefined;
  /** Absent when the file cannot be read. */
  design: Design | undefined;
}

/**
 * What a design's card shows of its file. The parser is loaded when it is first needed, so the
 * menu's first paint does not wait for it.
 */
export const readCardContent = async (
  text: string | undefined,
  fileName: string,
): Promise<CardContent> => {
  const unread = { title: fileName, description: undefined, design: undefined };
  if (text === undefined) return unread;

  const { parseDesignFile } = await import("@/components/canvas/design-file");
  const design = parseDesignFile(text)?.design;
  if (!design) return unread;

  const title = design.title.trim();
  const description = design.meta?.description?.trim();
  return {
    title: title === "" ? fileName : title,
    description: description === "" ? undefined : description,
    design,
  };
};
