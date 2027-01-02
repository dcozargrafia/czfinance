import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { SourceSelect } from '#/features/accounts/source-select';
import {
  cashAndProducts,
  findSource,
  useOpenSources,
  withoutSource,
  type SourceRef,
} from '#/features/accounts/sources';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { FieldError, FieldGroup, FieldLegend, FieldSet } from '@dqfinance/ui/field';
import { Spinner } from '@dqfinance/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import { toast } from 'sonner';
import { recurringTransferSide } from './recurring-transfer-side';
import {
  conversionPreview,
  conversionPreviewKey,
  useConvertRecurringExpense,
  type NewRecurringConversion,
} from './recurring-transfers-api';

/** The part of a recurring expense this conversion reads: what it is, where it leaves from, its currency. */
export type ConvertibleRecurringExpense = { id: string; currency: string; source: SourceRef };

/** Turns a whole recurring expense into a recurring transfer, asking what its past movements become (S7). */
export function ConvertRecurringExpenseDialog({ item }: { item: ConvertibleRecurringExpense }) {
  return (
    <DialogPanel
      trigger={
        <Button variant="ghost" size="sm">
          {m.recurring_convert_action()}
        </Button>
      }
      title={m.recurring_convert_title()}
    >
      {(close) => <ConvertForm item={item} close={close} />}
    </DialogPanel>
  );
}

function ConvertForm({ item, close }: { item: ConvertibleRecurringExpense; close: () => void }) {
  const { sources } = useOpenSources();
  const convert = useConvertRecurringExpense();
  const [toKey, setToKey] = useState('');
  const [history, setHistory] = useState<NewRecurringConversion['history']>('keep');
  // The expense already leaves one source, so the picker offers another own account in its currency.
  const options = withoutSource(cashAndProducts(sources), item.source).filter(
    (source) => source.currency === item.currency,
  );
  const destination = findSource(sources, toKey);
  const to = destination && recurringTransferSide(destination.ref);
  // "Convert them too" says what it rewrites before the user commits to it (S7).
  const preview = useQuery({
    queryKey: conversionPreviewKey(item.id, toKey),
    queryFn: () => (to ? conversionPreview(item.id, to) : Promise.resolve(undefined)),
    enabled: history === 'convert' && to !== undefined,
  });
  const ready = Boolean(destination) && (history === 'keep' || preview.data !== undefined);
  const previewNote = !to
    ? null
    : preview.data
      ? m.recurring_convert_preview({
          count: preview.data.movements,
          total: formatMoney(preview.data.totalCents / 100, preview.data.currency),
        })
      : preview.isPending
        ? m.recurring_convert_preview_loading()
        : m.recurring_convert_unavailable();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || !to) return;
    convert.mutate(
      { id: item.id, to, history },
      {
        onSuccess: () => {
          close();
          toast.success(m.toast_recurring_converted());
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <p className="text-sm text-muted-foreground">{m.recurring_convert_description()}</p>
        <SourceSelect
          id="convert-recurring-to"
          label={m.label_to()}
          hint={m.recurring_transfer_destination_hint()}
          options={options}
          value={toKey}
          onChange={setToKey}
        />
        <FieldSet>
          <FieldLegend>{m.recurring_convert_history()}</FieldLegend>
          {/* On a phone the two answers do not fit side by side. */}
          <ToggleGroup
            type="single"
            className="w-full max-sm:flex-col max-sm:items-stretch"
            aria-label={m.recurring_convert_history()}
            value={history}
            onValueChange={(value) => {
              if (value === 'keep' || value === 'convert') setHistory(value);
            }}
          >
            <ToggleGroupItem value="keep">{m.recurring_convert_keep()}</ToggleGroupItem>
            <ToggleGroupItem value="convert">{m.recurring_convert_convert()}</ToggleGroupItem>
          </ToggleGroup>
          {history === 'convert' && previewNote ? <p className="text-sm text-muted-foreground">{previewNote}</p> : null}
        </FieldSet>
        <FieldError>{convert.error?.message}</FieldError>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={convert.isPending || !ready}>
            {convert.isPending && <Spinner data-icon="inline-start" />}
            {m.recurring_convert_title()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
