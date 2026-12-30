/** Reason saved when the CEO edits a day without it counting as a correction. Days with it are not shown as "Corrected". */
export const EDIT_PREFIX = "Edited by CEO";
export const isPlainEdit = (reason: string | null | undefined) => !!reason && reason.startsWith(EDIT_PREFIX);
