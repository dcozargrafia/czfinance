import type { Category } from '#/features/categories/categories-api';
import { CategoryMark } from '#/features/categories/category-mark';
import { m } from '#/shared/i18n';
import { Field, FieldLabel } from '@dqfinance/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@dqfinance/ui/select';
import { missingCategoryLabel } from './missing-category-label';

type Kind = Category['kind'];

const kinds: { kind: Kind; label: () => string }[] = [
  { kind: 'expense', label: m.label_expense },
  { kind: 'income', label: m.label_income },
];

/** One category or all of them, offering the kind the type filter shows. */
export function CategoryFilter({
  id,
  categories,
  type,
  value,
  onChange,
}: {
  id: string;
  /** Undefined until they load. */
  categories: Category[] | undefined;
  type: Kind | 'all';
  value: string;
  onChange: (categoryId: string) => void;
}) {
  const known = categories?.some((category) => category.id === value);
  // The active one stays whatever it is: hidden, it could not be removed. The system ones are offered
  // only then, like in the other pickers: "Other expenses" would show twice, the user's and the automatic.
  const offered = (categories ?? []).filter(
    (category) => category.id === value || (category.systemKey === null && (type === 'all' || category.kind === type)),
  );
  const groups = kinds
    .map(({ kind, label }) => ({ kind, label, options: offered.filter((category) => category.kind === kind) }))
    .filter(({ options }) => options.length > 0);

  return (
    <Field>
      <FieldLabel htmlFor={id}>{m.label_category()}</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue placeholder={m.transactions_all_categories()} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="">{m.transactions_all_categories()}</SelectItem>
          {value && !known && <SelectItem value={value}>{missingCategoryLabel(categories)}</SelectItem>}
          {groups.map(({ kind, label, options }) => (
            <SelectGroup key={kind}>
              <SelectLabel>{label()}</SelectLabel>
              {options.map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  <span className="flex items-center gap-2">
                    {(category.icon || category.color) && <CategoryMark icon={category.icon} color={category.color} />}
                    {category.name}
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
