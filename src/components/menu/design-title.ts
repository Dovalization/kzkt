/**
 * What a design is called on the menu: the title its file gives it, as the board header shows
 * it, or the file's own name when the file has no title to show or cannot be read.
 *
 * The parser is loaded when it is first needed, so the menu's first paint does not wait for it.
 */
export const toDesignTitle = async (
  text: string | undefined,
  fileName: string,
): Promise<string> => {
  if (text === undefined) return fileName;

  const { parseDesignFile } = await import("@/components/canvas/design-file");
  const title = parseDesignFile(text)?.design.title.trim();
  return title === undefined || title === "" ? fileName : title;
};
