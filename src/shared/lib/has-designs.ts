/**
 * Whether this browser holds a design that somebody opened, known before the first paint.
 *
 * The server cannot know: the designs are in the browser. So a script in the head reads the
 * history of opens and marks the page, and the styles choose what to show from the first frame.
 */

/** The start of each key of the history of opens, one key for each workspace. */
export const RECENT_KEY_PREFIX = "kzkt.recent.";

/** On the root element, where the styles read it. */
export const HAS_DESIGNS_ATTRIBUTE = "data-has-designs";

export const HAS_DESIGNS_SCRIPT = `try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key.startsWith("${RECENT_KEY_PREFIX}")&&localStorage.getItem(key)!=="[]"){document.documentElement.setAttribute("${HAS_DESIGNS_ATTRIBUTE}","");break}}}catch{}`;
