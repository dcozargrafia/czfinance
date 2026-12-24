type MovementType = 'income' | 'expense';

/** What a movement says about who it is with: the counterparty name, else the bank's concept. */
export type RowText = { type: MovementType; title: string | null; description: string | null };

/**
 * What a recorded movement's statement said: the bank's or the import's own text, whatever title
 * the user gave it since (#131), so every rule that recognises a movement reads the same text
 * renamed or not. A movement recorded by hand has no statement text, so its title stands in; an
 * empty statement text means the statement sent none.
 */
export function statementText(movement: {
  type: MovementType;
  title: string | null;
  statementTitle: string | null;
  description: string | null;
}): RowText {
  const title = movement.statementTitle ?? movement.title;
  return { type: movement.type, title: title || null, description: movement.description };
}

/** Lowercase, no accents, single spaces: how two spellings of the same name compare. */
export function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The key two movements share when they are with the same party (S4): the counterparty name, or the
 * concept without its digits when the bank sent no name, since card numbers and dates vary per
 * movement. The prefix keeps a name from ever matching a concept.
 */
export function keyOf(row: RowText): string | undefined {
  const name = row.description ? normalize(row.description) : '';
  if (name) return `${row.type}|name|${name}`;
  const concept = row.title ? normalize(row.title.replace(/\d/g, ' ')) : '';
  // Punctuation alone ("12/03" without its digits) names nobody.
  if (/\p{L}/u.test(concept)) return `${row.type}|concept|${concept}`;
  return undefined;
}

/** A movement whose choice of category or contact the user already made. */
export type LearnedPick = RowText & { bookedOn: string; pickId: string };

/**
 * The pick to propose for a pending row, learned from history: for the same counterparty and type,
 * the pick used most often, the most recent on a tie. A pick of the other kind never applies:
 * `type` is part of the key.
 */
export function learnedPicks(history: LearnedPick[]): (row: RowText) => string | undefined {
  const tallies = new Map<string, Map<string, { count: number; latest: string }>>();
  for (const movement of history) {
    const key = keyOf(movement);
    if (!key) continue;
    const byPick = tallies.get(key) ?? new Map<string, { count: number; latest: string }>();
    const tally = byPick.get(movement.pickId) ?? { count: 0, latest: '' };
    byPick.set(movement.pickId, {
      count: tally.count + 1,
      latest: movement.bookedOn > tally.latest ? movement.bookedOn : tally.latest,
    });
    tallies.set(key, byPick);
  }

  return (row) => {
    const key = keyOf(row);
    const byPick = key ? tallies.get(key) : undefined;
    if (!byPick) return undefined;
    let best: { id: string; count: number; latest: string } | undefined;
    for (const [id, tally] of byPick) {
      if (!best || tally.count > best.count || (tally.count === best.count && tally.latest > best.latest))
        best = { id, ...tally };
    }
    return best?.id;
  };
}
