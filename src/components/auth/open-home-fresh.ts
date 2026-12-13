/** A full load of `/`, so nothing the tab read from the account's local designs stays in memory. */
export const openHomeFresh = (): void => {
  window.location.assign("/");
};
