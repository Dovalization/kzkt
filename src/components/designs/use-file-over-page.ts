import { useEffect, useState } from "react";

const hasFile = (event: DragEvent): boolean => event.dataTransfer?.types.includes("Files") ?? false;

/** A dropped folder arrives as a file that cannot be read, so the drop says which of the two it is. */
const isFolder = (event: DragEvent): boolean =>
  event.dataTransfer?.items?.[0]?.webkitGetAsEntry?.()?.isDirectory ?? false;

/**
 * A file dragged over any part of the page, and a file or a folder dropped there. A drag that is no
 * file, such as a text or a link, changes nothing.
 */
export const useFileOverPage = (
  onFileDropped: (file: File) => void,
  onFolderDropped: (name: string) => void,
): boolean => {
  const [isOver, setOver] = useState(false);

  useEffect(() => {
    const handleOver = (event: DragEvent): void => {
      if (!hasFile(event)) return;
      event.preventDefault();
      setOver(true);
    };
    const handleLeave = (event: DragEvent): void => {
      // A leave to nothing is a leave of the window, not of one element for another.
      if (event.relatedTarget === null) setOver(false);
    };
    const handleDrop = (event: DragEvent): void => {
      if (!hasFile(event)) return;
      event.preventDefault();
      setOver(false);
      const [file] = event.dataTransfer?.files ?? [];
      if (!file) return;
      if (isFolder(event)) onFolderDropped(file.name);
      else onFileDropped(file);
    };

    window.addEventListener("dragenter", handleOver);
    window.addEventListener("dragover", handleOver);
    window.addEventListener("dragleave", handleLeave);
    window.addEventListener("drop", handleDrop);
    return () => {
      window.removeEventListener("dragenter", handleOver);
      window.removeEventListener("dragover", handleOver);
      window.removeEventListener("dragleave", handleLeave);
      window.removeEventListener("drop", handleDrop);
    };
  }, [onFileDropped, onFolderDropped]);

  return isOver;
};
