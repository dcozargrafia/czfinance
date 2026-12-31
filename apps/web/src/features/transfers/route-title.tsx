import { m } from '#/shared/i18n';
import { transferRoute } from './transfer-side';
import type { Transfer } from './transfers-api';

/** The arrow between two sides, read as "to". The spaces around it are real, so a long line breaks there. */
export function RouteArrow() {
  return (
    <>
      {' '}
      <span aria-hidden className="mx-1 text-faint">
        →
      </span>{' '}
      <span className="sr-only">{` ${m.label_to()} `}</span>
    </>
  );
}

/** The two sides of a transfer as its title, in its row and at the head of its detail. */
export function RouteTitle({ transfer }: { transfer: Transfer }) {
  const { from, to } = transferRoute(transfer.from, transfer.to);
  return (
    <>
      {from}
      <RouteArrow />
      {to}
    </>
  );
}
