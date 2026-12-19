import { contactNameOf, useContactPick, type ContactPick } from '#/features/counterparties/contact-pick';
import { CounterpartySelect } from '#/features/counterparties/counterparty-select';
import { m } from '#/shared/i18n';
import { Badge } from '#/shared/ui/badge';
import { Button } from '#/shared/ui/button';
import type { InboxRow } from './inbox-api';

/**
 * Contact choices for the inbox: the learned suggestion per row, the screen-only override, the bulk
 * assign, and the accept payload they feed.
 */
export function useInboxContacts(rows: InboxRow[]) {
  return useContactPick(
    rows.map((row) => ({
      key: row.id,
      suggestedId: row.suggestedCounterpartyId ?? null,
      name: contactNameOf(row),
    })),
  );
}

/** One inbox row's contact picker, with its suggestion mark and the button to create a missing one. */
export function InboxContactField({ row, title, contacts }: { row: InboxRow; title: string; contacts: ContactPick }) {
  const creatable = contacts.creatable(row.id);
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <CounterpartySelect
        id={`inbox-contact-${row.id}`}
        label={m.contact_row({ title })}
        contacts={contacts.contacts}
        value={contacts.contactOf(row.id)}
        onChange={(counterpartyId) => contacts.setContact(row.id, counterpartyId)}
        className="max-w-72"
      />
      {contacts.isSuggested(row.id) && <Badge variant="outline">{m.contact_suggested()}</Badge>}
      {creatable && (
        <Button variant="outline" size="sm" onClick={() => void contacts.createFor(row.id)}>
          {m.contact_create({ name: creatable })}
        </Button>
      )}
    </div>
  );
}

/** One contact for every ticked row. */
export function InboxBulkContacts({ rows, contacts }: { rows: InboxRow[]; contacts: ContactPick }) {
  if (rows.length === 0) return null;
  return (
    <div className="grid gap-1">
      <label htmlFor="inbox-bulk-contact" className="label-mono text-muted-foreground">
        {m.label_contact()}
      </label>
      <CounterpartySelect
        id="inbox-bulk-contact"
        label={m.contact_bulk()}
        contacts={contacts.contacts}
        value=""
        onChange={(counterpartyId) =>
          contacts.assignBulk(
            counterpartyId,
            rows.map((row) => row.id),
          )
        }
        emptyLabel={m.contact_bulk_pick()}
        className="max-w-72"
      />
    </div>
  );
}
