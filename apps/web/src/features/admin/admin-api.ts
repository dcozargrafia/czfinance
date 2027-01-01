import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { authClient } from '#/features/auth/auth-client';
import { authErrorMessage } from '#/features/auth/auth-error';
import { ApiError, api, networkError, unwrap } from '#/shared/api';
import { m } from '#/shared/i18n';

export type AdminSettingsPatch = InferRequestType<typeof api.api.admin.settings.$patch>['json'];
export type Invite = InferResponseType<typeof api.api.admin.invites.$get, 200>[number];
export type NewInvite = InferRequestType<typeof api.api.admin.invites.$post>['json'];

const settingsQuery = queryOptions({
  queryKey: ['admin', 'settings'],
  queryFn: async () => unwrap(api.api.admin.settings.$get()),
});

const invitesQuery = queryOptions({
  queryKey: ['admin', 'invites'],
  queryFn: async () => unwrap(api.api.admin.invites.$get()),
});

const usersQuery = queryOptions({
  queryKey: ['admin', 'users'],
  queryFn: async () => {
    // Guests are users too; the list holds only people with an account.
    // shortcut: the first 500 accounts, no paging; add paging when a server outgrows it.
    const { data, error } = await authClient.admin
      .listUsers({
        query: { filterField: 'isAnonymous', filterValue: false, filterOperator: 'eq', limit: 500 },
      })
      .catch((cause: unknown) => {
        throw networkError(cause);
      });
    // With its status, so a refused read is not repeated.
    if (error) throw new ApiError('users_unreadable', m.error_load(), error.status);
    return data.users;
  },
});

export const useAdminSettings = () => useQuery(settingsQuery);
export const useInvites = () => useQuery(invitesQuery);
export const useUsers = () => useQuery(usersQuery);

export function useUpdateAdminSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: AdminSettingsPatch) => unwrap(api.api.admin.settings.$patch({ json })),
    onSuccess: async () => {
      // The public config drives the landing and the sign-up page.
      await queryClient.invalidateQueries({ queryKey: settingsQuery.queryKey });
      await queryClient.invalidateQueries({ queryKey: ['auth-config'] });
    },
  });
}

export function useCreateInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: NewInvite) => unwrap(api.api.admin.invites.$post({ json })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invitesQuery.queryKey }),
  });
}

export function useRevokeInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.admin.invites[':id'].$delete({ param: { id } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: invitesQuery.queryKey }),
  });
}

/** Role and ban changes go through Better Auth's admin endpoints; the server refuses them on yourself. */
export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (change: { userId: string; role?: 'super_admin' | 'user'; banned?: boolean }) => {
      const { userId, role, banned } = change;
      const request =
        role !== undefined
          ? authClient.admin.setRole({ userId, role })
          : banned
            ? authClient.admin.banUser({ userId })
            : authClient.admin.unbanUser({ userId });
      const { error } = await request.catch((cause: unknown) => {
        throw networkError(cause);
      });
      if (error) throw new Error(authErrorMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: usersQuery.queryKey }),
  });
}
