import { contactNameOf, useContactPick, type ContactPick } from '#/features/counterparties/contact-pick';
import { CounterpartySelect } from '#/features/counterparties/counterparty-select';
import { m } from '#/shared/i18n';
import { Badge } from '#/shared/ui/badge';
import { Button } from '#/shared/ui/button';

/** What one preview row says about its contact, keyed by the row's position in the statement. */
export type ImportContactRow = {
  title: string | null;
  description: string | null;
  suggestedCounterpartyId: string | null;
};

const keyOf = (index: number) => String(index);

/**
 * Contact choices for the CSV preview: one candidate per row, keyed by its position. The scope is the
 * preview the rows came from, so editing the statement drops the picks of the one before.
 */
export function useImportContacts(rows: ImportContactRow[], scope: unknown) {
  return useContactPick(
    rows.map((row, index) => ({
      key: keyOf(index),
      suggestedId: row.suggestedCounterpartyId ?? null,
      name: contactNameOf(row),
    })),
    scope,
  );
}

/** The contact picker of one preview row, with its suggestion mark and the button to create a missing one. */
export function ImportContactCell({ index, title, contacts }: { index: number; title: string; contacts: ContactPick }) {
  const key = keyOf(index);
  const creatable = contacts.creatable(key);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <CounterpartySelect
        id={`import-contact-${index}`}
        label={m.contact_row({ title })}
        contacts={contacts.contacts}
        value={contacts.contactOf(key)}
        onChange={(counterpartyId) => contacts.setContact(key, counterpartyId)}
        className="max-w-56"
      />
      {contacts.isSuggested(key) && <Badge variant="outline">{m.contact_suggested()}</Badge>}
      {creatable && (
        <Button variant="outline" size="sm" onClick={() => void contacts.createFor(key)}>
          {m.contact_create({ name: creatable })}
        </Button>
      )}
    </div>
  );
}

/** One contact for every row that will be imported. */
export function ImportBulkContacts({
  rows,
  contacts,
}: {
  /** The positions of the rows that will be imported, duplicates left out. */
  rows: number[];
  contacts: ContactPick;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="grid max-w-72 gap-1">
      <label htmlFor="import-bulk-contact" className="label-mono text-muted-foreground">
        {m.label_contact()}
      </label>
      <CounterpartySelect
        id="import-bulk-contact"
        label={m.contact_bulk()}
        contacts={contacts.contacts}
        value=""
        onChange={(counterpartyId) => contacts.assignBulk(counterpartyId, rows.map(keyOf))}
        emptyLabel={m.contact_bulk_pick()}
      />
    </div>
  );
}
