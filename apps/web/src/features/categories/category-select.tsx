import { cn } from 'cn';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';
import type { Category } from './categories-api';
import { CategoryMark } from './category-mark';

/** A category picker with the category mark; the empty choice is "Other". */
export function CategorySelect({
  id,
  label,
  categories,
  value,
  onChange,
  emptyLabel,
  className,
}: {
  id: string;
  /** The accessible name of the control, since the row already names the movement it belongs to. */
  label: string;
  categories: Category[];
  value: string;
  onChange: (categoryId: string) => void;
  emptyLabel: string;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label={label} className={cn('w-full', className)}>
        <SelectValue placeholder={emptyLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="">{emptyLabel}</SelectItem>
        {categories.map((category) => (
          <SelectItem key={category.id} value={category.id}>
            <span className="flex items-center gap-2">
              <CategoryMark icon={category.icon} color={category.color} />
              {category.name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
