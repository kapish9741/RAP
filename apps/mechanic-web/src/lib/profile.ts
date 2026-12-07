import { useQuery } from '@tanstack/react-query';

import type { MechanicProfile, ReferenceData } from '@roadside/contracts';
import { ApiRequestError } from '@roadside/ui';

import { api } from './config.js';

/** The signed-in mechanic's profile, or null before onboarding has started. */
export function useMechanicProfile(enabled: boolean) {
  return useQuery({
    queryKey: ['mechanic-profile'],
    enabled,
    queryFn: async () => {
      try {
        return await api<MechanicProfile>('/v1/mechanic/profile');
      } catch (error) {
        if (error instanceof ApiRequestError && (error.status === 404 || error.status === 403))
          return null;
        throw error;
      }
    },
  });
}

export function useReferenceData() {
  return useQuery({
    queryKey: ['reference'],
    queryFn: () => api<ReferenceData>('/v1/reference/capabilities'),
    staleTime: 10 * 60_000,
  });
}
