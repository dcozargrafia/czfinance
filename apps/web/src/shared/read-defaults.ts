import { ApiError } from './api';

/** What asking again cannot change: the API refused the request. Too many requests (429) does pass. */
const isRefused = ({ status }: ApiError) => status >= 400 && status < 500 && status !== 429;

/**
 * Whether a failed read is repeated by itself: once, and only when it can end differently. One that
 * already waited for its whole time limit is not, or the error would take twice as long to show.
 */
export const retryRead = (failures: number, error: Error) =>
  failures < 1 && !(error instanceof ApiError && (error.code === 'timeout' || isRefused(error)));

/** How every query of the app reads. */
export const readDefaults = {
  staleTime: 30_000,
  retry: retryRead,
  // Offline, the default waits for the connection with no error, so a section would load forever.
  networkMode: 'always',
  // That mode turns this off unless it is asked for.
  refetchOnReconnect: true,
} as const;
