import { toast } from "@/components/ui/toast";

import type { DesignStore } from "@/design/store";

interface UndoToastMessage {
  title: string;
  description?: string;
}

/**
 * Runs an edit, then offers to undo it in a toast. Undo reverses every entry the edit added.
 *
 * The toast closes when those entries stop being the latest, after a later edit or an undo from
 * somewhere else: from then on its Undo would do nothing or reverse a different edit, and a
 * button that does nothing reads as broken.
 */
export const runWithUndoToast = (
  store: DesignStore,
  edit: () => void,
  message: UndoToastMessage,
): void => {
  const positionsBefore = new Set(store.getState().undoable.map((target) => target.logPosition));
  edit();
  const addedPositions = new Set(
    store
      .getState()
      .undoable.map((target) => target.logPosition)
      .filter((position) => !positionsBefore.has(position)),
  );
  const latestPosition = store.getState().undoable.at(-1)?.logPosition;
  if (addedPositions.size === 0 || latestPosition === undefined) return;

  const isLatest = (): boolean => store.getState().undoable.at(-1)?.logPosition === latestPosition;
  const undoEdit = (): void => {
    if (!isLatest()) return;
    addedPositions.forEach(() => {
      store.getState().undo();
    });
  };

  const toastId = toast.add({
    ...message,
    type: "success",
    actionProps: { children: "Undo", onClick: undoEdit },
    onRemove: () => {
      stopWatching();
    },
  });
  const stopWatching = store.subscribe(() => {
    if (isLatest()) return;
    stopWatching();
    toast.close(toastId);
  });
};
