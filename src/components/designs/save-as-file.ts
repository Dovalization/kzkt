/**
 * Hand bytes made in this tab to the user as a file.
 *
 * A blob URL and a synthetic click, because there is no server to fetch it from — the bytes were
 * assembled here and never left. Revoked at once: the download has already started by the time
 * the click returns, and an unrevoked blob URL fixes its bytes for the life of the document.
 */
export const saveAsFile = (contents: BlobPart, fileName: string): void => {
  const url = URL.createObjectURL(new Blob([contents]));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
};
