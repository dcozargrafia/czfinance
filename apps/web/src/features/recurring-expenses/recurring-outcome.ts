/**
 * The outcome of a confirm/skip attempt: the first failure to show, or null when neither failed.
 * The pending list's error comes before the schedule's, so the closest one wins.
 */
export function firstRecurringError(...errors: (Error | null)[]): Error | null {
  return errors.find((error) => error != null) ?? null;
}
