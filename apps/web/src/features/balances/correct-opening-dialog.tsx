import { useState } from 'react';
import { toast } from 'sonner';
import { useCorrectOpening } from '#/features/accounts/accounts-api';
import { ApiError } from '#/shared/api';
import { formatDate } from '#/shared/dates';
import { useDebounced } from '#/shared/hooks/use-debounced';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Field, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { Spinner } from '@dqfinance/ui/spinner';
import { useOpeningPreview, type SourceAdjustment } from './adjustments-api';
import { announcement } from './opening-announcement';

function CorrectOpeningForm({ opening, close }: { opening: SourceAdjustment; close: () => void }) {
  const correct = useCorrectOpening();
  const [typed, setTyped] = useState(String(opening.observedBalance));
  const settled = useDebounced(typed);
  const preview = useOpeningPreview(opening.id, settled === '' ? null : Number(settled));
  // Only an announcement for the amount on screen can be saved: never the one of an amount typed before.
  const announced = typed !== '' && typed === settled && !preview.isFetching ? preview.data : undefined;
  const isCard = opening.source.type === 'card';
  const on = { date: formatDate(opening.adjustedAt) };

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!announced) return;
    correct.mutate(
      { id: opening.id, json: { observedBalance: Number(typed), announced: announced.corrected } },
      {
        onSuccess: () => {
          close();
          toast.success(m.toast_opening_corrected());
        },
        // Today moved meanwhile: what was typed stays, and the new balance is announced before another try.
        onError: (failure) => {
          if (failure instanceof ApiError && failure.code === 'balance_changed') void preview.refetch();
        },
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="opening-observed">
            {`${isCard ? m.opening_debt_on(on) : m.opening_balance_on(on)} (${opening.currency})`}
          </FieldLabel>
          <Input
            id="opening-observed"
            type="number"
            step="0.01"
            inputMode="decimal"
            required
            autoFocus
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              correct.reset();
            }}
          />
        </Field>
        <div aria-live="polite" className="grid min-h-12 content-start gap-1 text-sm text-ink tabular-nums">
          {announced
            ? announcement(announced).map((line) => <p key={line}>{line}</p>)
            : typed !== '' && !preview.isError && <p className="text-muted-foreground">{m.opening_working_out()}</p>}
        </div>
        <FieldError>{(correct.error ?? preview.error)?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={!announced || correct.isPending}>
            {correct.isPending && <Spinner data-icon="inline-start" />}
            {m.action_save()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

/** Corrects a source's opening balance, saying before saving what today's balance will be. */
export function CorrectOpeningDialog({ opening }: { opening: SourceAdjustment }) {
  return (
    <DialogPanel
      trigger={
        <Button variant="link" className="w-fit">
          {m.opening_correct()}
        </Button>
      }
      title={m.opening_correct_title()}
      description={m.opening_correct_description()}
    >
      {(close) => <CorrectOpeningForm opening={opening} close={close} />}
    </DialogPanel>
  );
}
