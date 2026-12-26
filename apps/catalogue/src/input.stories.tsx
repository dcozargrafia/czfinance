import { m } from '@dqfinance/i18n/messages';
import { Input } from '@dqfinance/ui/input';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Input });

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="empty">
        <Input aria-label={m.transactions_search()} placeholder={m.transactions_search_placeholder()} />
      </Specimen>
      <Specimen name="filled">
        <Input aria-label={m.label_title()} defaultValue={m.category_default_food()} />
      </Specimen>
      <Specimen name="hover" force="hover">
        <Input aria-label={m.label_title()} defaultValue={m.category_default_food()} />
      </Specimen>
      <Specimen name="focus" force="focus">
        <Input aria-label={m.label_title()} defaultValue={m.category_default_food()} />
      </Specimen>
      <Specimen name="disabled">
        <Input aria-label={m.label_title()} defaultValue={m.category_default_food()} disabled />
      </Specimen>
      <Specimen name="invalid">
        <Input aria-label={m.label_title()} defaultValue={m.category_default_food()} aria-invalid />
      </Specimen>
      <Specimen name="date">
        <Input type="date" aria-label={m.label_date()} defaultValue="2026-03-14" />
      </Specimen>
      <Specimen name="password">
        <Input type="password" aria-label={m.label_password()} defaultValue="correct horse" />
      </Specimen>
      <Specimen name="file">
        <Input type="file" aria-label={m.import_file()} />
      </Specimen>
    </Specimens>
  ),
});
