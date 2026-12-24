/**
 * Tells an object that piles up in every run from a few that the browser adds on its own
 */
export const defaultRepetitions = 10;

/**
 * Names the files of a check whose name has neither letters nor digits
 */
export const fallbackSlug = 'check';

export const closedPageMessage = 'page closed; it has to stay open until the check is done';
export const chromiumOnlyMessage = 'heap snapshots are Chromium only, no CDP session for the page';
export const replacedContextMessage = 'page reloaded or navigated; JS context replaced, so the snapshots cannot be compared';
