import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { INVALIDATION_DRIVEN_STALE_MS, invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type CardCycle = InferResponseType<(typeof api.api)['card-statements']['cycles']['$get'], 200>[number];

/** Where each credit card stands in its cycle, with its latest statement (design D16). */
export function useCardCycles() {
  return useQuery({
    queryKey: [queryKeys.cardCycles],
    queryFn: async () => unwrap(api.api['card-statements'].cycles.$get()),
    staleTime: INVALIDATION_DRIVEN_STALE_MS,
  });
}

export type NewCardStatement = InferRequestType<(typeof api.api)['card-statements']['$post']>['json'];

/** Records what a card's statement asks for; the same cut again replaces it. */
export function useRecordCardStatement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: NewCardStatement) => unwrap(api.api['card-statements'].$post({ json })),
    onSuccess: () => void invalidateFor(queryClient, 'cardStatements'),
  });
}
