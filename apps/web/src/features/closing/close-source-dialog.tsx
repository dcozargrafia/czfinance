import { useNavigate } from '@tanstack/react-router';
import type { SourceRef } from '#/features/accounts/sources';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { FieldError } from '@dqfinance/ui/field';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { Spinner } from '@dqfinance/ui/spinner';
import { toast } from 'sonner';
import { CloseBlockers } from './close-blockers';
import { useCloseSource, useClosingState, useDeleteSource, type ClosingState } from './closing-api';

/** Never a bare "Close": the dialog's own button says that. */
const closeLabels = {
  product: m.closing_close_account,
  card: m.closing_close_card,
  cash_wallet: m.closing_close_cash,
};

const namesOf = (items: { name: string }[]) => items.map(({ name }) => name).join(', ');

/** Closing a source, or deleting one created by mistake, with what each one does before it happens. */
export function CloseSourceDialog({ source, name }: { source: SourceRef; name: string }) {
  return (
    <DialogPanel
      trigger={<Button variant="outline">{m.closing_title()}</Button>}
      title={`${m.closing_title()} · ${name}`}
    >
      {(close) => <ClosingOptions source={source} close={close} />}
    </DialogPanel>
  );
}

function ClosingOptions({ source, close }: { source: SourceRef; close: () => void }) {
  const state = useClosingState(source);
  if (isLoading(state)) return <ListSkeleton rows={2} />;
  if (state.data === undefined) return <LoadError queries={[state]} />;

  const { blockers, closesCards, hasHistory } = state.data;
  return (
    <div className="grid gap-6">
      {blockers.length > 0 ? (
        <CloseBlockers blockers={blockers} source={source} onNavigate={close} />
      ) : (
        <CloseBlock source={source} cards={closesCards} close={close} />
      )}
      {!hasHistory && <DeleteBlock source={source} state={state.data} close={close} />}
    </div>
  );
}

function CloseBlock({
  source,
  cards,
  close,
}: {
  source: SourceRef;
  cards: ClosingState['closesCards'];
  close: () => void;
}) {
  const closeSource = useCloseSource();
  return (
    <div className="grid gap-3">
      <p className="text-soft">{m.closing_explain()}</p>
      {cards.length > 0 && <p className="text-soft">{m.closing_with_cards({ names: namesOf(cards) })}</p>}
      <FieldError>{closeSource.error?.message}</FieldError>
      <Button
        className="justify-self-end"
        disabled={closeSource.isPending}
        onClick={() =>
          closeSource.mutate(source, {
            onSuccess: () => {
              close();
              toast.success(m.toast_source_closed());
            },
          })
        }
      >
        {closeSource.isPending && <Spinner data-icon="inline-start" />}
        {closeLabels[source.type]()}
      </Button>
    </div>
  );
}

/** Only for a source with no history: one that has any is closed, never deleted. */
function DeleteBlock({ source, state, close }: { source: SourceRef; state: ClosingState; close: () => void }) {
  const remove = useDeleteSource();
  const navigate = useNavigate();
  return (
    <div className="grid gap-3 border-t border-line pt-6">
      <h3 className="font-medium text-ink">{m.closing_delete_heading()}</h3>
      {state.deletable ? (
        <>
          <p className="text-soft">
            {m.closing_delete_explain()}
            {state.emptiesBank && ` ${m.closing_delete_bank({ bank: state.emptiesBank })}`}
          </p>
          <FieldError>{remove.error?.message}</FieldError>
          <Button
            variant="destructive"
            className="justify-self-end"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(source, {
                onSuccess: () => {
                  close();
                  toast.success(m.toast_source_deleted());
                  void navigate({ to: '/accounts' });
                },
              })
            }
          >
            {remove.isPending && <Spinner data-icon="inline-start" />}
            {m.action_delete()}
          </Button>
        </>
      ) : (
        <p className="text-soft">{m.closing_delete_children({ names: namesOf(state.children) })}</p>
      )}
    </div>
  );
}
