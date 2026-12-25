/** A full load of `/`, so nothing the tab read from the account's local designs stays in memory. */
export const openHomeFresh = (): void => {
  window.location.assign("/");
};

/** The same load in the place of this page in the history, so that Back does not come here again. */
export const openHomeInPlace = (): void => {
  window.location.replace("/");
};
