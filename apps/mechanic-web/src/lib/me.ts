import { useQuery } from '@tanstack/react-query';

import type { Me } from '@roadside/contracts';
import { ApiRequestError } from '@roadside/ui';

import { api } from './config.js';

/** The signed-in user, or null when signed out. Server state lives in TanStack Query. */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api<Me>('/v1/me');
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}
