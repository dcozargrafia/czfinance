import { m } from '@dqfinance/i18n/messages';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@dqfinance/ui/select';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Select });

function CategorySelect({
  value,
  open,
  disabled,
  invalid,
}: {
  value?: string;
  open?: boolean;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <Select defaultValue={value} defaultOpen={open} disabled={disabled}>
      <SelectTrigger aria-label={m.label_category()} aria-invalid={invalid}>
        <SelectValue placeholder={m.label_none()} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="">{m.label_none()}</SelectItem>
        <SelectGroup>
          <SelectLabel>{m.label_expense()}</SelectLabel>
          <SelectItem value="food">{m.category_default_food()}</SelectItem>
          <SelectItem value="housing">{m.category_default_housing()}</SelectItem>
          <SelectItem value="health" disabled>
            {m.category_default_health()}
          </SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>{m.label_income()}</SelectLabel>
          <SelectItem value="salary">{m.category_default_salary()}</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export const Variants = meta.story({
  render: () => (
    <Specimens>
      <Specimen name="empty">
        <CategorySelect />
      </Specimen>
      <Specimen name="chosen">
        <CategorySelect value="food" />
      </Specimen>
      <Specimen name="hover" force="hover">
        <CategorySelect value="food" />
      </Specimen>
      <Specimen name="focus" force="focus">
        <CategorySelect value="food" />
      </Specimen>
      <Specimen name="disabled">
        <CategorySelect value="food" disabled />
      </Specimen>
      <Specimen name="invalid">
        <CategorySelect invalid />
      </Specimen>
    </Specimens>
  ),
});

export const Open = meta.story({
  render: () => (
    <div className="max-w-xs">
      <CategorySelect value="housing" open />
    </div>
  ),
});
