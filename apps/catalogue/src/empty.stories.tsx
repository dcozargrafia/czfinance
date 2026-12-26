import { m } from '@dqfinance/i18n/messages';
import { Button } from '@dqfinance/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@dqfinance/ui/empty';
import { InboxIcon } from 'lucide-react';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Empty });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="title">
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.spending_empty()}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      </Specimen>
      <Specimen name="with description">
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.transactions_search_empty()}</EmptyTitle>
            <EmptyDescription>{m.transactions_search_empty_description()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Specimen>
      <Specimen name="with icon and action" wide>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>{m.accounts_empty()}</EmptyTitle>
            <EmptyDescription>{m.accounts_empty_description()}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button>{m.action_create()}</Button>
          </EmptyContent>
        </Empty>
      </Specimen>
    </Specimens>
  ),
});
