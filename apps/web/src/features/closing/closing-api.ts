import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferResponseType } from 'hono/client';
import type { SourceRef } from '#/features/accounts/sources';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

const closing = api.api.closing[':type'][':id'];

export type ClosingState = InferResponseType<typeof closing.$get, 200>;
export type CloseBlocker = ClosingState['blockers'][number];

/** What closing or deleting the source would do now. Never from the cache: a payment made since may have settled a reason. */
export function useClosingState(source: SourceRef) {
  return useQuery({
    queryKey: [queryKeys.accounts, 'closing', source.type, source.id],
    queryFn: async () => unwrap(closing.$get({ param: source })),
    staleTime: 0,
    gcTime: 0,
  });
}

/** A refused write refreshes too: something changed since the state on screen was read. */
function useClosingMutation(mutationFn: (source: SourceRef) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSettled: () => void invalidateFor(queryClient, 'accounts') });
}

export const useCloseSource = () => useClosingMutation((param) => unwrap(closing.close.$post({ param })));
export const useReopenSource = () => useClosingMutation((param) => unwrap(closing.reopen.$post({ param })));
export const useDeleteSource = () => useClosingMutation((param) => unwrap(closing.$delete({ param })));
