import type { ReactNode } from 'react';
import { m } from '@dqfinance/i18n/messages';
import { StatusDot } from '@dqfinance/ui/status-dot';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: StatusDot });

const State = ({ children }: { children: ReactNode }) => (
  <span className="label-mono flex items-center gap-2 text-muted-foreground">{children}</span>
);

/** Always with its text: at this size the two look alike, and the dot says nothing by itself. */
export const States = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="default">
        <State>
          <StatusDot />
          {m.landing_chat_status()}
        </State>
      </Specimen>
      <Specimen name="pending">
        <State>
          <StatusDot pending />
          {m.landing_chat_status_pending()}
        </State>
      </Specimen>
    </Specimens>
  ),
});
