// The user's saved timezone, set by the signed-in shell. Until it is set (signed-out pages, before settings load)
// the date helpers fall back to the device's.
let current: string | undefined;

export const userTimeZone = () => current;

/** The shell calls this on every render, so it only writes when the zone actually changes. */
export function setUserTimeZone(timeZone: string | undefined): boolean {
  if (timeZone === current) return false;
  current = timeZone;
  return true;
}

export function resetTimeZoneForTests() {
  current = undefined;
}
