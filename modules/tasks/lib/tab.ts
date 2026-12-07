/**
 * Identifies this browser tab. Requests whose answer already holds the changed task send it,
 * and the live ping that follows carries it back, so the tab doesn't re-read its own change.
 */
export const TAB_HEADER = "x-vv-tab";
export const TAB_ID = Math.random().toString(36).slice(2, 12);
