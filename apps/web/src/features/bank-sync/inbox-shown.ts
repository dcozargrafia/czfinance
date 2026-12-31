/** How many rows the inbox shows at first, and how many more "See more" brings (#282). */
export const INBOX_STEP = 25;

/**
 * The first `limit` rows of the list, whatever the account. An account cut short keeps its `total`, and
 * the ones the cut leaves out whole come in `next`, so the page can name them. `firstHidden` is the row
 * that "See more" starts with.
 */
export function shownGroups<Row extends { id: string }, Group extends { rows: Row[] }>(
  groups: (Group & { rows: Row[] })[],
  limit: number,
) {
  let room = limit;
  const cut = groups.map((group) => {
    const rows = group.rows.slice(0, room);
    room -= rows.length;
    return { ...group, rows, total: group.rows.length };
  });
  return {
    shown: cut.filter((group) => group.rows.length > 0),
    next: cut.filter((group) => group.rows.length === 0),
    firstHidden: groups.flatMap((group) => group.rows)[limit]?.id,
  };
}
