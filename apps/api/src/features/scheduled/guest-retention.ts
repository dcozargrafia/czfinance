/**
 * A guest is kept at least this many days after it was created, and for as long as a session of it was
 * renewed within them. Renewed, not alive: a session outlives its last use by thirty days, and an
 * abandoned demo should not.
 */
const GUEST_RETENTION_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A guest created, or a session last renewed, before this instant is past the retention. */
export const guestCutoff = (now: Date) => new Date(now.getTime() - GUEST_RETENTION_DAYS * DAY_MS);
