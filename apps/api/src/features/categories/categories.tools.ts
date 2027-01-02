import { toolDefinition } from '@tanstack/ai';
import type { McpContext } from '../../shared/mcp-context';
import { createCategory, createCategoryInput } from './create-category';
import { deleteCategory, deleteCategoryInput } from './delete-category';
import { listCategories, listCategoriesInput } from './list-categories';
import { mergeCategories, mergeCategoriesInput } from './merge-categories';
import { updateCategory, updateCategoryToolInput } from './update-category';

export const categoryTools = [
  toolDefinition({
    name: 'list_categories',
    description:
      'List the categories for transactions and their ids (used in create_transaction). includeSystem adds the ones booked automatically (FX difference, bank fees).',
    inputSchema: listCategoriesInput,
    metadata: { annotations: { readOnlyHint: true } },
  }).server<McpContext>(async (input, ctx) => ({
    categories: await listCategories(ctx.context.db, ctx.context.userId, ctx.context.locale, input),
  })),

  toolDefinition({
    name: 'create_category',
    description:
      'Add an income or expense category. Check list_categories first to avoid duplicates. icon and color are optional marks.',
    inputSchema: createCategoryInput,
  }).server<McpContext>((input, ctx) => createCategory(ctx.context.db, ctx.context.userId, input)),

  toolDefinition({
    name: 'update_category',
    description:
      'Rename a category and set its mark. null clears the icon or the color. The kind of a category never changes.',
    inputSchema: updateCategoryToolInput,
  }).server<McpContext>(({ id, ...input }, ctx) => updateCategory(ctx.context.db, ctx.context.userId, id, input)),

  toolDefinition({
    name: 'delete_category',
    description:
      'Delete a category that no movement, no recurring expense and no budget uses. A movement, a recurring expense or a budget still using it blocks the delete: merge the category into another one instead. Confirm with the user first.',
    inputSchema: deleteCategoryInput,
    metadata: { annotations: { destructiveHint: true } },
  }).server<McpContext>((input, ctx) => deleteCategory(ctx.context.db, ctx.context.userId, input.id)),

  toolDefinition({
    name: 'merge_categories',
    description:
      'Merge a category into another one of the same kind: its movements, its recurring expenses and its budget move over and it disappears; when both have a budget, the source limit is dropped and the target one wins. Use it to rename a category that is already in use. Confirm with the user first.',
    inputSchema: mergeCategoriesInput,
    metadata: { annotations: { destructiveHint: true } },
  }).server<McpContext>((input, ctx) => mergeCategories(ctx.context.db, ctx.context.userId, input)),
] as const;
