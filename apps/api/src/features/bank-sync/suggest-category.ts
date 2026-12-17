type MovementType = 'income' | 'expense'

/** What an inbox row says about who it is with: the counterparty name, else the bank's concept. */
type RowText = { type: MovementType; title: string | null; description: string | null }

/** An accepted bank row, with the category its movement carries today. */
export type LearnedMovement = RowText & {
  bookedOn: string
  categoryId: string
  categoryKind: MovementType
  /** A system category ("Other expenses", fees, FX) is a default, not the user's choice. */
  system: boolean
}

/** Lowercase, no accents, single spaces: how two spellings of the same name compare. */
function normalize(text: string) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * The key two movements share when they are with the same party (S4): the counterparty name, or the
 * concept without its digits when the bank sent no name, since card numbers and dates vary per
 * movement. The prefix keeps a name from ever matching a concept.
 */
function keyOf(row: RowText): string | undefined {
  const name = row.description ? normalize(row.description) : ''
  if (name) return `${row.type}|name|${name}`
  const concept = row.title ? normalize(row.title.replace(/\d/g, ' ')) : ''
  // Punctuation alone ("12/03" without its digits) names nobody.
  if (/\p{L}/u.test(concept)) return `${row.type}|concept|${concept}`
  return undefined
}

/**
 * The category to propose for a pending row (S3–S5), learned from the bank movements the user
 * already accepted: for the same counterparty and type, the category used most often, the most
 * recent on a tie. System categories never count, and a category of the other kind never applies.
 */
export function suggestCategories(history: LearnedMovement[]): (row: RowText) => string | undefined {
  const tallies = new Map<string, Map<string, { count: number; latest: string }>>()
  for (const movement of history) {
    if (movement.system || movement.categoryKind !== movement.type) continue
    const key = keyOf(movement)
    if (!key) continue
    const byCategory = tallies.get(key) ?? new Map<string, { count: number; latest: string }>()
    const tally = byCategory.get(movement.categoryId) ?? { count: 0, latest: '' }
    byCategory.set(movement.categoryId, {
      count: tally.count + 1,
      latest: movement.bookedOn > tally.latest ? movement.bookedOn : tally.latest,
    })
    tallies.set(key, byCategory)
  }

  return (row) => {
    const key = keyOf(row)
    const byCategory = key ? tallies.get(key) : undefined
    if (!byCategory) return undefined
    let best: { id: string; count: number; latest: string } | undefined
    for (const [id, tally] of byCategory) {
      if (!best || tally.count > best.count || (tally.count === best.count && tally.latest > best.latest))
        best = { id, ...tally }
    }
    return best?.id
  }
}
