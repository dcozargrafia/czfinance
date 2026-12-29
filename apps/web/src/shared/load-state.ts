// Pure rules for a section that reads: what it knows of its query. No imports, so `node --test` runs it as-is.

type Read = { data?: unknown; error: unknown; errorUpdateCount: number; isPlaceholderData: boolean };

/** Whether a query has no answer of its own: nothing, or only the previous key's rows. */
const isEmpty = (query: Read) => query.data === undefined || query.isPlaceholderData;

/**
 * Whether the last read failed, until one succeeds. Trying again clears `error` on a query that never
 * had data, and the count is what still tells that retry from a first load.
 */
export const hasFailed = (query: Read) => query.error !== null || (isEmpty(query) && query.errorUpdateCount > 0);

/** Whether to draw the skeleton: a first load, never a retry, which keeps its error on screen. */
export const isLoading = (query: Read) => query.data === undefined && !hasFailed(query);

/** Whether a failure left nothing to show. With older data on screen, the error goes beside it. */
export const isMissing = (query: Read) => hasFailed(query) && isEmpty(query);
