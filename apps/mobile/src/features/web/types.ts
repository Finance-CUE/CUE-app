/**
 * Khata S2, Khata on the web: what /api/v1/shared sends someone using a group
 * they were invited to. Groups belong to the person who made them (the creator).
 */
import type { GroupActivity, GroupSplit } from '../money/types.ts';

export type SharedGroup = {
  id: string;
  name: string;
  icon: string;
  owner_name: string;
  /** The member id this login holds. */
  me: string;
  my_balance_paise: number;
};

export type SharedGroups = {
  groups: SharedGroup[];
  /** Groups they asked to join that the creator hasn't answered yet. */
  waiting: string[];
};

export type SharedMember = {
  id: string;
  name: string;
  is_owner: boolean;
  is_you: boolean;
  linked: boolean;
  removed: boolean;
  balance_paise: number;
};

export type SharedExpense = {
  id: string;
  description: string;
  category: string;
  amount_paise: number;
  paid_by: string;
  split: GroupSplit;
  shares: Record<string, number>;
  weights: Record<string, number>;
  occurred_on: string;
  note: string | null;
  recorded_by: string | null;
  /** Added by you: you can change it here. */
  yours: boolean;
};

export type SharedSettlement = {
  id: string;
  from_member: string;
  to_member: string;
  amount_paise: number;
  occurred_on: string;
  note: string | null;
  recorded_by: string | null;
};

export type SharedDetail = {
  group: SharedGroup;
  members: SharedMember[];
  settle_up: { from_member: string; to_member: string; amount_paise: number }[];
  expenses: SharedExpense[];
  settlements: SharedSettlement[];
};

export type SharedActivity = GroupActivity & { by_member: string | null };

export type JoinInfo = {
  group_id: string;
  group_name: string;
  group_icon: string;
  owner_name: string;
  members: { id: string; name: string; taken: boolean }[];
  status: 'member' | 'waiting' | null;
};

export type SharedExpenseInput = {
  client_key: string;
  description: string;
  category: string;
  amount_paise: number;
  paid_by: string;
  split: 'equal' | 'exact';
  participants: string[];
  shares: Record<string, number>;
  occurred_on: string;
  note?: string | null;
};

export type SharedPaymentInput = {
  client_key: string;
  from_member: string;
  to_member: string;
  amount_paise: number;
  occurred_on: string;
  note?: string | null;
};
