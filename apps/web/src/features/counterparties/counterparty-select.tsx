import { cn } from 'cn';
import { m } from '#/shared/i18n';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '#/shared/ui/select';
import type { Counterparty } from './counterparties-api';

/** Stands in for "no contact": the Select keeps every item's value non-empty. */
const NONE = 'none';

/** A contact picker; the empty choice leaves the movement with no contact. */
export function CounterpartySelect({
  id,
  label,
  contacts,
  value,
  onChange,
  emptyLabel,
  className,
}: {
  id: string;
  /** The accessible name of the control, since the row already names the movement it belongs to. */
  label: string;
  contacts: Counterparty[];
  value: string;
  onChange: (counterpartyId: string) => void;
  emptyLabel?: string;
  className?: string;
}) {
  const none = emptyLabel ?? m.contact_pick_none();
  return (
    <Select value={value === '' ? NONE : value} onValueChange={(next) => onChange(next === NONE ? '' : next)}>
      <SelectTrigger id={id} aria-label={label} className={cn('w-full', className)}>
        <SelectValue placeholder={none} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{none}</SelectItem>
        {contacts.map((contact) => (
          <SelectItem key={contact.id} value={contact.id}>
            {contact.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
