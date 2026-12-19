import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { m } from '#/shared/i18n';
import { api, unwrap } from '#/shared/api';
import { toast } from 'sonner';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type Webhook = InferResponseType<typeof api.api.webhooks.$get, 200>[number];
export type NewWebhook = InferRequestType<typeof api.api.webhooks.$post>['json'];

export const webhooksQuery = queryOptions({
  queryKey: [queryKeys.webhooks],
  queryFn: async () => unwrap(api.api.webhooks.$get()),
});

export function useWebhooks() {
  return useQuery(webhooksQuery);
}

export function useCreateWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: NewWebhook) => unwrap(api.api.webhooks.$post({ json })),
    onSuccess: () => invalidateFor(queryClient, 'webhooks'),
  });
}

export function useDeleteWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.webhooks[':id'].$delete({ param: { id } })),
    onSuccess: () => invalidateFor(queryClient, 'webhooks'),
  });
}

/** Announces the bills and recurring transfers that fall due inside the lead time the user set, and says when a hook missed one. */
export function useCheckDueBills() {
  return useMutation({
    mutationFn: async () => unwrap(api.api.webhooks.check.$post()),
    onSuccess: ({ failures }) => {
      if (failures.length > 0) toast(m.webhooks_check_failed());
    },
  });
}
