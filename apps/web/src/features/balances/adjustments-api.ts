import { useQuery } from '@tanstack/react-query';
import type { InferResponseType } from 'hono/client';
import type { SourceRef } from '#/features/accounts/sources';
import { api, unwrap } from '#/shared/api';
import { queryKeys } from '#/shared/query-keys';

const adjustments = api.api['balance-adjustments'];

export type SourceAdjustment = InferResponseType<typeof adjustments.$get, 200>[number];

/** Every correction of one source, newest first. Under the balances: any movement can change a difference. */
export const useSourceAdjustments = (source: SourceRef) =>
  useQuery({
    queryKey: [queryKeys.balances, 'adjustments', source.type, source.id],
    queryFn: async () => unwrap(adjustments.$get({ query: { sourceType: source.type, sourceId: source.id } })),
  });

/** Today's balance if the opening were `observedBalance`, worked out by the server; it writes nothing. */
export const useOpeningPreview = (id: string, observedBalance: number | null) =>
  useQuery({
    queryKey: [queryKeys.balances, 'opening-preview', id, observedBalance],
    queryFn: async () =>
      unwrap(
        adjustments[':id'].correction.$get({ param: { id }, query: { observedBalance: String(observedBalance) } }),
      ),
    enabled: observedBalance !== null,
    // What it announces is about to be saved, so an answer from before is never good enough.
    staleTime: 0,
    gcTime: 0,
  });
