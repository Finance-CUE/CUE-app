import { api } from '@/lib/api';

import type {
  JoinInfo,
  SharedActivity,
  SharedDetail,
  SharedExpense,
  SharedExpenseInput,
  SharedGroups,
  SharedPaymentInput,
} from './types';

export async function fetchSharedGroups(): Promise<SharedGroups> {
  return (await api.get<SharedGroups>('/shared/groups')).data;
}

export async function fetchSharedGroup(id: string): Promise<SharedDetail> {
  return (await api.get<SharedDetail>(`/shared/groups/${id}`)).data;
}

export async function fetchSharedActivity(id: string): Promise<SharedActivity[]> {
  return (await api.get<{ activity: SharedActivity[] }>(`/shared/groups/${id}/activity`)).data.activity;
}

export async function addSharedExpense({ groupId, body, today }: { groupId: string; body: SharedExpenseInput; today: string }): Promise<SharedExpense> {
  return (await api.post<SharedExpense>(`/shared/groups/${groupId}/expenses`, body, { params: { today } })).data;
}

export async function editSharedExpense({ id, body, today }: { id: string; body: SharedExpenseInput; today: string }): Promise<SharedExpense> {
  return (await api.put<SharedExpense>(`/shared/expenses/${id}`, body, { params: { today } })).data;
}

export async function deleteSharedExpense(id: string): Promise<void> {
  await api.delete(`/shared/expenses/${id}`);
}

export async function addSharedPayment({ groupId, body, today }: { groupId: string; body: SharedPaymentInput; today: string }): Promise<'saved' | 'waiting'> {
  return (await api.post<{ status: 'saved' | 'waiting' }>(`/shared/groups/${groupId}/settlements`, body, { params: { today } })).data.status;
}

export async function fetchJoin(token: string): Promise<JoinInfo> {
  return (await api.get<JoinInfo>(`/shared/join/${token}`)).data;
}

export async function askToJoin({ token, memberId }: { token: string; memberId: string }): Promise<void> {
  await api.post(`/shared/join/${token}`, { member_id: memberId });
}
