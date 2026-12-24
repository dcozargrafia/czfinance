/**
 * What the new-movement form proposes so an expense takes an amount and one tap: the last source
 * used on this device, and the category most used with that source.
 */

/** The remembered source while it still exists; otherwise the only source, or no choice. */
export function initialSourceKey(sourceKeys: readonly string[], remembered: string | null): string {
  if (remembered && sourceKeys.includes(remembered)) return remembered;
  return sourceKeys.length === 1 ? (sourceKeys[0] ?? '') : '';
}

type CategorizedMovement = { category: { id: string; system: boolean }; excluded: boolean };

/**
 * The category used most often in `movements` (newest first), among the ones the form offers.
 * Movements that do not count and system categories are atypical, so they never decide it; a tie
 * goes to the category used most recently.
 */
export function mostUsedCategoryId(
  movements: readonly CategorizedMovement[],
  offeredIds: readonly string[],
): string | undefined {
  const offered = new Set(offeredIds);
  const counts = new Map<string, number>();
  for (const { category, excluded } of movements) {
    if (excluded || category.system || !offered.has(category.id)) continue;
    counts.set(category.id, (counts.get(category.id) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestCount = 0;
  // Map keeps first-insertion order, which is newest first: a strict ">" leaves a tie to the newest.
  for (const [id, count] of counts) {
    if (count > bestCount) {
      best = id;
      bestCount = count;
    }
  }
  return best;
}
