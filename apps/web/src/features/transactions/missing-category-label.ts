import type { Category } from '#/features/categories/categories-api';
import { m } from '#/shared/i18n';

/**
 * What to call the filtered category when the list does not hold it: the id comes from the URL, so it
 * may be deleted or merged since, or the list may still be loading (`categories` is undefined).
 */
export function missingCategoryLabel(categories: Category[] | undefined): string {
  return categories ? m.transactions_category_gone() : m.label_category();
}
