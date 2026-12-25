const STORAGE_KEY = "kzkt.landing.opening";
const SEEN = "seen";
/** The cover lifts by itself at this time too, so the page shows as soon as the film can no longer start. */
export const LATEST_START_MS = 2500;

/** Whether the opening should run: not seen before, motion allowed, and storage that answers. */
export const isOpeningWanted = (): boolean => {
  try {
    return (
      window.localStorage.getItem(STORAGE_KEY) !== SEEN &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
};

/** Whether the film can still start before the page would show: a late start covers a page already read. */
export const isOpeningOnTime = (): boolean => performance.now() < LATEST_START_MS;

/** The script that decides before the first paint whether the cover shows. */
export const OPENING_DECISION_SCRIPT = `try{var s=localStorage,k=${JSON.stringify(STORAGE_KEY)};if(s.getItem(k)!==${JSON.stringify(SEEN)}&&!matchMedia("(prefers-reduced-motion: reduce)").matches){s.setItem(k+".probe","1");s.removeItem(k+".probe");document.documentElement.dataset.opening="1"}}catch(e){}`;

export const markSeen = () => {
  try {
    window.localStorage.setItem(STORAGE_KEY, SEEN);
  } catch {
    // Refused storage was refused at the decision too, so the opening never ran.
  }
};
