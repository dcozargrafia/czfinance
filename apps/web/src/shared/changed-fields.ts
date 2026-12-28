/**
 * What an edit form sends: only the fields that differ from the ones it opened with. A price changed
 * here must not write back the date another device moved meanwhile.
 */
export const changedFields = <T extends object>(before: T, after: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof T])),
  ) as Partial<T>;
