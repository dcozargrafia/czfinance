import { useState } from 'react'
import { useCounterparties, useCreateCounterparty } from './counterparties-api'

/** Lowercase, no accents, single spaces: the same rule the server's suggestion keys compare names with. */
export const normalizeContactName = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** The longest name a contact takes, as the API validates it. */
const NAME_MAX = 80

/**
 * The name to create a contact with for a movement: the counterparty name, else the concept without
 * its digits, cut to the name limit. Undefined when the text names nobody.
 */
export function contactNameOf(row: { title: string | null; description: string | null }): string | undefined {
  const name = (row.description ?? '').trim() || (row.title ?? '').replace(/\d/g, ' ').replace(/\s+/g, ' ').trim()
  const cut = name.slice(0, NAME_MAX).trim()
  return /\p{L}/u.test(cut) ? cut : undefined
}

/** What one row offers to pick: its key, the contact learned for it, and the name it would create. */
export type ContactCandidate = { key: string; suggestedId: string | null; name: string | undefined }

/**
 * Contact choices for a list of rows: the screen-only choice per row, the learned suggestion, a
 * contact that already goes by the row's name, and creating the missing one as a business.
 */
export function useContactPick(candidates: ContactCandidate[]) {
  const query = useCounterparties({})
  const create = useCreateCounterparty()
  // Contact choices live only on screen: the movement is booked with them and nothing is stored before.
  const [overrides, setOverrides] = useState<Record<string, string>>({})
  const contacts = Array.isArray(query.data) ? query.data : []
  const byKey = new Map(candidates.map((candidate) => [candidate.key, candidate]))
  const matching = (name: string | undefined) =>
    name ? contacts.find((contact) => normalizeContactName(contact.name) === normalizeContactName(name)) : undefined

  /** The contact the row books with: the chosen one, else the suggestion, else one already named alike. */
  const contactOf = (key: string) => {
    const candidate = byKey.get(key)
    return overrides[key] ?? candidate?.suggestedId ?? matching(candidate?.name)?.id ?? ''
  }
  const isSuggested = (key: string) => {
    const candidate = byKey.get(key)
    return Boolean(candidate?.suggestedId) && !overrides[key]
  }
  /** The name to create for a row nothing matches yet; undefined when there is nothing to create. */
  const creatable = (key: string) => {
    const candidate = byKey.get(key)
    if (!candidate?.name || overrides[key] || candidate.suggestedId || matching(candidate.name)) return undefined
    return candidate.name
  }
  const setContact = (key: string, counterpartyId: string) =>
    setOverrides((current) => ({ ...current, [key]: counterpartyId }))
  const assignBulk = (counterpartyId: string, keys: string[]) => {
    if (!counterpartyId) return
    setOverrides((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, counterpartyId])) }))
  }
  /** Creates the contact a row proposes, as a business, and picks it for that row. */
  const createFor = async (key: string) => {
    const name = creatable(key)
    if (!name) return
    const created = await create.mutateAsync({ name, kind: 'business' })
    setContact(key, created.id)
  }
  /** What the accept or import call sends: only the rows that end up with a contact. */
  const contactIdsFor = (keys: string[]) => {
    const entries = keys.flatMap((key) => {
      const counterpartyId = contactOf(key)
      return counterpartyId ? [[key, counterpartyId] as const] : []
    })
    return entries.length ? Object.fromEntries(entries) : undefined
  }
  return { contacts, contactOf, isSuggested, creatable, setContact, assignBulk, createFor, contactIdsFor }
}

export type ContactPick = ReturnType<typeof useContactPick>
