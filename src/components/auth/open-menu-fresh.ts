import { sceneHref } from "@/app/scenes";

/** A full load of the menu, so nothing the tab read from the account's local designs stays in memory. */
export const openMenuFresh = (): void => {
  window.location.assign(sceneHref.menu());
};

/** The same load in the place of this page in the history, so that Back does not come here again. */
export const openMenuInPlace = (): void => {
  window.location.replace(sceneHref.menu());
};
