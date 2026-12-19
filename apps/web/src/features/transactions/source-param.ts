import { z } from 'zod';
import type { SourceRef } from '../accounts/sources';

const sourceParam = z.tuple([z.enum(['product', 'cash_wallet', 'card']), z.string().regex(/^[^\s:]+$/)]);

export function parseSourceParam(value: string | undefined): SourceRef | undefined {
  const result = sourceParam.safeParse(value?.split(':'));
  if (!result.success) return undefined;
  const [type, id] = result.data;
  return { type, id };
}
