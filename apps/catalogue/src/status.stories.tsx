import { m } from '@dqfinance/i18n/messages';
import { Status } from '@dqfinance/ui/status';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Status });

export const Kinds = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="on">
        <Status kind="on">{m.bank_connections_status_active()}</Status>
      </Specimen>
      <Specimen name="pending">
        <Status kind="pending">{m.bank_connections_status_pending()}</Status>
      </Specimen>
      <Specimen name="off">
        <Status kind="off">{m.label_inactive()}</Status>
      </Specimen>
      <Specimen name="warning">
        <Status kind="warning">{m.bank_connections_status_expired()}</Status>
      </Specimen>
      <Specimen name="error">
        <Status kind="error">{m.bank_connections_status_failed()}</Status>
      </Specimen>
    </Specimens>
  ),
});
