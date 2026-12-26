import { m } from '@dqfinance/i18n/messages';
import { Textarea } from '@dqfinance/ui/textarea';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Textarea });

const rows = '2026-03-02;Mercadona;-48.20\n2026-03-05;Metro;-12.00\n2026-03-28;Nomina;1850.00';

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="empty">
        <Textarea aria-label={m.import_paste()} placeholder={m.import_paste_hint()} />
      </Specimen>
      <Specimen name="filled">
        <Textarea aria-label={m.import_paste()} defaultValue={rows} />
      </Specimen>
      <Specimen name="hover" force="hover">
        <Textarea aria-label={m.import_paste()} defaultValue={rows} />
      </Specimen>
      <Specimen name="focus" force="focus">
        <Textarea aria-label={m.import_paste()} defaultValue={rows} />
      </Specimen>
      <Specimen name="disabled">
        <Textarea aria-label={m.import_paste()} defaultValue={rows} disabled />
      </Specimen>
      <Specimen name="invalid">
        <Textarea aria-label={m.import_paste()} defaultValue={rows} aria-invalid />
      </Specimen>
    </Specimens>
  ),
});
