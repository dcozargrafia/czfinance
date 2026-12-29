import type { AccountsTree } from '#/features/accounts/accounts-api';
import { SourceLine } from '#/features/accounts/source-line';
import { formatDate } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { Section, rowsClass } from '@dqfinance/ui/page';
import { closedSources } from './closed-sources';
import { ReopenButton } from './reopen-button';

const mono = 'label-mono text-muted-foreground';

/** The closed accounts, cash and cards, after the open ones; nothing while there are none. */
export function ClosedSourcesSection({ tree }: { tree: AccountsTree }) {
  const closed = closedSources(tree);
  if (closed.length === 0) return null;

  return (
    <Section label={m.closing_section()}>
      <ul className={rowsClass}>
        {closed.flatMap((source) => [
          <SourceLine
            key={source.ref.id}
            to={source.ref}
            name={source.name}
            badges={
              <>
                <span className={mono}>{source.bankName ?? m.label_cash()}</span>
                <span className={mono}>{m.closing_closed_on({ date: formatDate(source.closedAt) })}</span>
              </>
            }
            actions={<ReopenButton source={source.ref} name={source.name} />}
          />,
          ...source.children.map((child) => (
            <SourceLine
              key={child.ref.id}
              nested
              to={child.ref}
              name={child.name}
              badges={<span className={mono}>{m.closing_closed_on({ date: formatDate(child.closedAt) })}</span>}
            />
          )),
        ])}
      </ul>
    </Section>
  );
}
