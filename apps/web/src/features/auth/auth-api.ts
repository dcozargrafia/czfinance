import { queryOptions, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '#/shared/api';
import { queryKeys } from '#/shared/query-keys';

// The reset link is only worth offering when the server can send one.
export const authConfigQuery = queryOptions({
  queryKey: [queryKeys.authConfig],
  queryFn: async () => await unwrap(api.api['auth-config'].$get()),
  staleTime: 5 * 60_000,
});

export function useAuthConfig() {
  return useQuery(authConfigQuery);
}
