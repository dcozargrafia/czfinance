import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';

export type OnboardingInput = InferRequestType<typeof api.api.onboarding.$post>['json'];

export function useCompleteOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: OnboardingInput) => unwrap(api.api.onboarding.$post({ json })),
    onSuccess: () => void invalidateFor(queryClient, 'allUserData'),
  });
}
