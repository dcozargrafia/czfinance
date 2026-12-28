import { Link } from '@tanstack/react-router';
import { useBankConnections, type BankConnectionRow } from '#/features/accounts/bank-connections-api';
import { m } from '#/shared/i18n';
import { Button } from '@dqfinance/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';

/** An authorization that was started but never finished sent nothing, so it is not a bank yet. */
const wasConnected = ({ status }: BankConnectionRow) => status === 'active' || status === 'expired';

/** Nothing waits: all reviewed, or no bank to send anything. Until that is known, only the title shows. */
export function InboxEmpty() {
  const { data: connections } = useBankConnections();
  const hasBank = connections?.some(wasConnected);
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{m.inbox_empty()}</EmptyTitle>
        {hasBank !== undefined && (
          <EmptyDescription>{hasBank ? m.inbox_empty_hint() : m.inbox_empty_no_bank_hint()}</EmptyDescription>
        )}
      </EmptyHeader>
      {hasBank === false && (
        <EmptyContent>
          <Button variant="outline" asChild>
            <Link to="/accounts">{m.bank_connections_connect()}</Link>
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
