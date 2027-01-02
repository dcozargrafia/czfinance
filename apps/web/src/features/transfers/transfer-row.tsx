import { useRef } from 'react';
import { formatDate } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { formatMoney } from '#/shared/money';
import { Button } from '@dqfinance/ui/button';
import { Status } from '@dqfinance/ui/status';
import { RouteArrow, RouteTitle } from './route-title';
import { TransferDetailDialog } from './transfer-detail-dialog';
import { transferRoute } from './transfer-side';
import { useMarkTransferReceived, type Transfer } from './transfers-api';

const Slash = () => (
  <>
    {' '}
    <span aria-hidden className="text-faint">
      /
    </span>{' '}
  </>
);

/**
 * One transfer: which accounts it joins, and the amount. The row opens it to see, edit, undo or delete
 * it. Mark received stays in sight, beside that button and not inside: a button holds no other control.
 */
export function TransferRow({ transfer, closed }: { transfer: Transfer; closed: boolean }) {
  const row = useRef<HTMLButtonElement>(null);
  const markReceived = useMarkTransferReceived();
  const { detail } = transferRoute(transfer.from, transfer.to);
  const foreign = transfer.receivedCurrency !== transfer.sentCurrency;
  return (
    <li className="flex flex-wrap items-center justify-end gap-x-4">
      <TransferDetailDialog
        transfer={transfer}
        closed={closed}
        trigger={
          // Spans, not paragraphs: a button holds phrasing content only.
          <button
            ref={row}
            type="button"
            className="group grid min-w-0 basis-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 py-4 text-left sm:flex-1 sm:basis-0"
          >
            {/* It wraps instead of being cut: the destination comes last, and the row exists to say it. */}
            <span className="font-medium break-words text-ink transition-transform duration-500 group-hover:translate-x-1">
              <RouteTitle transfer={transfer} />
            </span>
            <span className="text-right font-medium text-ink tabular-nums">
              {formatMoney(transfer.sentAmount, transfer.sentCurrency)}
            </span>
            <span
              className={
                foreign
                  ? 'label-mono break-words text-muted-foreground'
                  : 'label-mono col-span-2 break-words text-muted-foreground'
              }
            >
              {!transfer.receivedAt && (
                <Status kind="on" className="mr-2">
                  {m.label_in_transit()}
                </Status>
              )}
              <time dateTime={transfer.sentAt} className="whitespace-nowrap">
                {formatDate(transfer.sentAt)}
              </time>
              {detail.length > 0 && <Slash />}
              {detail[0]}
              {detail[1] && <RouteArrow />}
              {detail[1]}
              {/* On a phone the note would cost a line or more; the detail has it. */}
              {transfer.note && (
                <span className="max-sm:hidden">
                  <Slash />
                  {transfer.note}
                </span>
              )}
            </span>
            {foreign && (
              <span className="label-mono text-right text-muted-foreground tabular-nums">
                {formatMoney(transfer.receivedAmount, transfer.receivedCurrency)}
              </span>
            )}
          </button>
        }
      />
      {!transfer.receivedAt && (
        <Button
          variant="outline"
          size="sm"
          className="mb-4 sm:mb-0"
          disabled={markReceived.isPending}
          onClick={() => {
            // This button goes once it is received, and the keyboard would start again from the top of the page.
            row.current?.focus();
            markReceived.mutate(transfer.id);
          }}
        >
          {m.transfers_mark_received()}
        </Button>
      )}
    </li>
  );
}
