import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as webApi from './api';

/** Everything here is under ['shared']: any change refreshes it all. */
function useSharedMutation<A, R>(fn: (args: A) => Promise<R>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    retry: false,
    onSettled: () => client.invalidateQueries({ queryKey: ['shared'] }),
  });
}

export const useSharedGroups = (enabled = true) =>
  useQuery({ queryKey: ['shared', 'groups'], queryFn: webApi.fetchSharedGroups, enabled, refetchOnWindowFocus: true });

export const useSharedGroup = (id: string) =>
  useQuery({ queryKey: ['shared', 'group', id], queryFn: () => webApi.fetchSharedGroup(id), refetchOnWindowFocus: true, retry: false });

export const useSharedActivity = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ['shared', 'activity', id], queryFn: () => webApi.fetchSharedActivity(id), enabled });

export const useJoinInfo = (token: string, enabled: boolean) =>
  useQuery({ queryKey: ['shared', 'join', token], queryFn: () => webApi.fetchJoin(token), enabled, retry: false });

export const useAddSharedExpense = () => useSharedMutation(webApi.addSharedExpense);
export const useEditSharedExpense = () => useSharedMutation(webApi.editSharedExpense);
export const useDeleteSharedExpense = () => useSharedMutation(webApi.deleteSharedExpense);
export const useAddSharedPayment = () => useSharedMutation(webApi.addSharedPayment);
export const useAskToJoin = () => useSharedMutation(webApi.askToJoin);
