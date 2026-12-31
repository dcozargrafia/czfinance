import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import { ListMore } from '#/shared/ui/list-more';
import { Button } from '@dqfinance/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { PageHeader, Section, Sections, rowsClass } from '@dqfinance/ui/page';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { sourceKey, useSources } from '#/features/accounts/sources';
import { NewTransferDialog } from './new-transfer-dialog';
import { TransferRow } from './transfer-row';
import { useTransferPages } from './transfers-api';

export function TransfersPage() {
  const transfers = useTransferPages({ limit: 100 });
  const { sources } = useSources();
  const closedKeys = new Set(sources.filter((source) => source.closed).map((source) => source.key));

  return (
    <Sections>
      <PageHeader
        title={m.transfers_title()}
        actions={<NewTransferDialog trigger={<Button variant="outline">{m.transfers_new()}</Button>} />}
      />

      <Section label={m.transfers_all()}>
        {isLoading(transfers) ? (
          <ListSkeleton rows={5} />
        ) : transfers.data === undefined ? (
          <LoadError queries={[transfers]} />
        ) : transfers.data.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{m.transfers_empty()}</EmptyTitle>
              <EmptyDescription>{m.transfers_empty_description()}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-8">
            <ul className={rowsClass}>
              {transfers.data.map((transfer) => (
                <TransferRow
                  key={transfer.id}
                  transfer={transfer}
                  // One closed side is enough to keep the transfer: only its note still changes.
                  closed={closedKeys.has(sourceKey(transfer.from)) || closedKeys.has(sourceKey(transfer.to))}
                />
              ))}
            </ul>
            <ListMore query={transfers} shown={transfers.data.length} />
          </div>
        )}
      </Section>
    </Sections>
  );
}
