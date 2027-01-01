export type Category =
  | 'food'
  | 'groceries'
  | 'transport'
  | 'shopping'
  | 'bills'
  | 'subscription'
  | 'fun'
  | 'other';
export type Direction = 'lent' | 'borrowed';

/** All amounts are integer paise; dates are YYYY-MM-DD, datetimes ISO strings. */
export type Spend = {
  id: string;
  description: string;
  amount_paise: number;
  category: Category;
  spent_on: string;
  created_at: string;
};

export type KhataEntry = {
  id: string;
  direction: Direction;
  person: string;
  amount_paise: number;
  note: string | null;
  created_at: string;
  /** P3: what is still open after part payments (older servers leave it out). */
  outstanding_paise?: number | null;
  due_on?: string | null;
};

/** Khata K1: where part of a person's balance comes from. Positive: they owe you. */
export type PersonPart = {
  place: 'personal' | 'group';
  group_id?: string | null;
  group_name?: string | null;
  group_icon?: string | null;
  paise: number;
};

export type OpenEntry = {
  id: string;
  direction: Direction;
  amount_paise: number;
  outstanding_paise: number;
  occurred_on: string;
  due_on?: string | null;
  note?: string | null;
};

/** One balance per person across personal Khata and every group. */
export type KhataPerson = {
  key: string;
  name: string;
  net_paise: number;
  parts: PersonPart[];
  entries: OpenEntry[];
  due_on?: string | null;
  since?: string | null;
};

export type KhataPeople = {
  owed_to_you_paise: number;
  owed_count: number;
  you_owe_paise: number;
  owe_count: number;
  people: KhataPerson[];
};

export type TrendPoint = { date: string; balance_paise: number | null; spent_paise: number };

export type StartingMoney = {
  bank_paise: number;
  cash_paise: number;
  set_at: string;
};

export type MoneySummary = {
  net_worth_paise: number | null;
  starting_money: StartingMoney | null;
  owed_to_you_paise: number;
  you_owe_paise: number;
  /** Logged after the balance was last set; already taken off net_worth_paise. */
  spent_since_update_paise: number;
  /** Money lent and marked settled since then; already added to net_worth_paise. */
  received_since_update_paise: number;
  /** Bank + cash now, or null before a balance is set. Equals net worth. */
  balance_paise: number | null;
};

export type Nudges = {
  pre_spend: boolean;
  patterns: boolean;
  weekly: boolean;
  /** Khata K3: due dates and money open for a month. */
  khata?: boolean;
  /** v1.4 P2: reminders to log. */
  log?: boolean;
  /** v1.4 P2: bill and subscription reminders. */
  bills?: boolean;
  /** v1.4 P2: the reminder time, "21:00"; null until the user picks one. */
  log_time?: string | null;
};

export type NudgeKind =
  | 'pattern' | 'pre_spend' | 'spike' | 'weekly' | 'subscription' | 'khata'
  // v1.4 P2
  | 'log_reminder' | 'spending_up' | 'streak' | 'streak_broken' | 'milestone' | 'salary' | 'bill'
  | 'inactive' | 'large_purchase';

export type PlannedNudge = {
  id: string;
  kind: NudgeKind;
  title: string;
  body: string;
  /** ISO 8601 with the offset of the requested zone. */
  fire_at: string;
  /** Khata notifications: whose screen a tap opens. */
  person?: string | null;
  /** v1.4 P2: where a tap goes: "log", "dues", "jar:<id>", "person:<name>", ... */
  screen?: string | null;
  /** v1.4 P2: "log" adds the "Add expense" and "Nothing today" buttons. */
  category?: 'log' | null;
};

/** You › Notifications: one that went out in the last 30 days. */
export type InboxItem = {
  id: string;
  kind: NudgeKind;
  title: string;
  body: string;
  fire_at: string;
  screen: string | null;
  /** The archetype whose mascot sits beside it; null for CUE's own voice. */
  archetype: string | null;
  opened: boolean;
};

export type NotificationAction = 'open' | 'add_expense' | 'nothing_today';

export type KhataInput = {
  direction: Direction;
  person: string;
  amount_paise: number;
  note?: string | null;
  /** The account chip: where the money left (lent) or arrived (borrowed). */
  account_id?: string;
  /** Makes a retry return the same entry instead of saving a second one. */
  client_key?: string;
  /** P3 Quick Add: when it happened (default today) and an optional due date. */
  occurred_on?: string;
  due_on?: string | null;
};
/** GET /money/net-worth: section 8 figures as of `on`, plus open accounts. */
export type NetWorth = {
  on: string;
  available_paise: number;
  other_assets_paise: number;
  receivables_paise: number;
  card_dues_paise: number;
  borrowings_paise: number;
  other_liabilities_paise: number;
  total_assets_paise: number;
  total_liabilities_paise: number;
  net_worth_paise: number;
  /** Null hides the line: no full previous month yet. */
  change_this_month_paise: number | null;
  accounts: Account[];
  /** v1.4: archived accounts; any money left in them still counts above. */
  archived_accounts?: Account[];
  /** P3 breakdown rows: personal Khata and groups apart (suggestion 10). */
  money_lent_paise?: number;
  money_borrowed_paise?: number;
  group_owed_paise?: number;
  group_owe_paise?: number;
};
export type TxnType =
  | 'opening'
  | 'income'
  | 'expense'
  | 'transfer'
  | 'refund'
  | 'adjustment'
  | 'lend'
  | 'borrow'
  | 'repayment_received'
  | 'repayment_made';
export type LedgerTxn = {
  id: string;
  client_key: string;
  type: TxnType;
  amount_paise: number;
  account_id: string | null;
  to_account_id: string | null;
  category: string | null;
  description: string | null;
  note: string | null;
  reason: string | null;
  /** The scheduled item it belongs to: a payment marked paid, or saved with Recurring on. */
  schedule_id?: string | null;
  /** P3 group rows: the group and the expense or settlement they come from. */
  group_id?: string | null;
  group_expense_id?: string | null;
  group_settlement_id?: string | null;
  /** Khata K2: the one-person split it belongs to (an expense and a lend or borrow). */
  split_id?: string | null;
  occurred_on: string;
  /** v1.4: the time of day it happened, when known (saved on the same day). */
  occurred_at?: string | null;
  /** v1.4: how it was logged (quick_add, ask, voice, receipt, split, group, ...). */
  source?: string | null;
  /** v1.4: 1 when saved, +1 on every change. */
  version?: number | null;
  created_at: string;
  deleted: boolean;
};
/** GET /money/accounts/{id}: the account screen. */
export type AccountDetail = {
  account: Account;
  money_in_this_month_paise: number;
  money_out_this_month_paise: number;
  /** v1.4: anything besides the opening balance. Without, it can be deleted. */
  has_entries?: boolean;
  /** Newest first; closing is null before the "Balance on" date. */
  months: { month: string; money_in_paise: number; money_out_paise: number; closing_paise: number | null }[];
};
export type AccountUpdate = { name: string; bank: string | null };
export type AccountInput = {
  client_key: string;
  name: string;
  kind: AccountKind;
  /** Bank slug from banks.ts; omitted for cash or "Other". */
  bank?: string;
  /** For a credit card, the amount due on balance_on. */
  opening_paise: number;
  balance_on: string;
};
/** POST /money/transactions: what Quick Add saves in P0. */
export type EntryInput = {
  client_key: string;
  type: 'expense' | 'income' | 'transfer';
  amount_paise: number;
  account_id: string;
  to_account_id?: string;
  category?: string;
  description?: string;
  note?: string;
  occurred_on: string;
  /** More options, Recurring: the entry repeats, next on `next_on`. */
  repeat?: Repeat;
  /** v1.4: how it was logged. The server takes quick_add when missing. */
  source?: EntrySource;
};
/** Typed in Quick Add, or a form filled by Ask CUE, by voice or from a receipt. */
export type EntrySource = 'quick_add' | 'ask' | 'voice' | 'receipt';
export type Repeat = { frequency: RepeatFrequency; next_on: string; variable?: boolean };
/** PATCH /money/transactions/{id}: every field is sent; the type never changes. */
export type EntryUpdate = {
  amount_paise: number;
  account_id: string;
  to_account_id: string | null;
  category: string | null;
  description: string | null;
  note: string | null;
  occurred_on: string;
};
export type AdjustInput = {
  client_key: string;
  /** The balance the bank shows; for a card, the amount due. */
  actual_paise: number;
  reason: string;
  occurred_on: string;
};
export type AccountKind = 'savings' | 'current' | 'cash' | 'credit_card' | 'other';
export type Account = {
  id: string;
  name: string;
  kind: AccountKind;
  bank: string | null;
  icon: string | null;
  archived: boolean;
  /** Negative for a card with money due; null before its "Balance on" date. */
  balance_paise: number | null;
  created_at: string;
  /** Goal Jars (suggestion 14): money set aside here, and what is left. */
  in_jars_paise?: number;
  free_paise?: number | null;
  /** v1.4: where entry forms start when there is no last-used account. */
  is_default?: boolean;
};
export type PaymentMethod = 'cash' | 'upi';

// P1: scheduled payments and recurring income (spec 4.8) ------------------------

export type ScheduleKind = 'subscription' | 'bill' | 'rent' | 'emi' | 'other' | 'income';
export type RepeatFrequency = 'monthly' | 'quarterly' | 'yearly';
export type Frequency = RepeatFrequency | 'once';

/** GET /money/scheduled: an active item and its next unanswered due date. */
export type Schedule = {
  id: string;
  kind: ScheduleKind;
  name: string;
  amount_paise: number;
  frequency: Frequency;
  billing_day: number;
  account_id: string | null;
  category: string | null;
  /** Mark paid asks for the amount (variable bills and income). */
  variable: boolean;
  reminder: boolean;
  active: boolean;
  next_due_on: string | null;
  created_at: string;
};

/** POST and PATCH /money/scheduled. `next_on` is the next due date. */
export type ScheduleInput = {
  kind: ScheduleKind;
  name: string;
  amount_paise: number;
  frequency: Frequency;
  next_on: string;
  account_id: string;
  category?: string | null;
  variable: boolean;
  reminder: boolean;
};

/** GET /money/dues: one due date. 'due' after its date means "Was it paid?". */
export type Occurrence = {
  schedule_id: string;
  kind: ScheduleKind;
  name: string;
  amount_paise: number;
  frequency: Frequency;
  account_id: string | null;
  category: string | null;
  variable: boolean;
  reminder: boolean;
  due_on: string;
  status: 'due' | 'paid' | 'skipped';
  transaction_id: string | null;
};

export type PayInput = {
  client_key: string;
  due_on: string;
  amount_paise: number;
  account_id: string;
  occurred_on: string;
};

// P1: money in and out (spec 4.4, 4.6, 4.3) -------------------------------------

/** GET /money/month: this month's four tiles, 1st to today. */
export type MonthSummary = {
  month: string;
  income_paise: number;
  salary_paise: number;
  other_income_paise: number;
  expenses_paise: number;
  daily_average_paise: number;
  /** 1st to the same day of last month. */
  expenses_same_days_last_month_paise: number;
  savings_paise: number;
  /** Null ("—") with no income. */
  savings_rate: number | null;
  dues_paise: number;
  dues_count: number;
  /** Largest first, refunds taken off. */
  categories: { category: string; paise: number }[];
  /** Null hides the line: no salary date yet. */
  left_to_spend: {
    per_day_paise: number;
    free_paise: number;
    dues_before_paise: number;
    next_salary_on: string;
  } | null;
};

export type MonthPoint = {
  month: string;
  income_paise: number;
  salary_paise: number;
  expenses_paise: number;
  savings_paise: number;
  savings_rate: number | null;
};

export type CashFlowPeriod = 'week' | 'month' | 'quarter';
export type CashFlowBucket = { start: string; end: string; income_paise: number; expenses_paise: number; count: number };
export type CashFlow = {
  period: CashFlowPeriod;
  buckets: CashFlowBucket[];
  received_paise: number;
  spent_paise: number;
  remaining_paise: number;
  /** False under 3 days of data. */
  enough_data: boolean;
};

export type NetWorthHistory = {
  points: { on: string; net_worth_paise: number }[];
  history_starts: string | null;
};

/** GET /money/position: the "Your position on" sheet. */
export type Position = {
  on: string;
  available_paise: number;
  other_assets_paise: number;
  receivables_paise: number;
  card_dues_paise: number;
  borrowings_paise: number;
  other_liabilities_paise: number;
  total_assets_paise: number;
  total_liabilities_paise: number;
  net_worth_paise: number;
};

// P2: Goal Jars (spec 4.7) ---------------------------------------------------------

export type JarMethod = 'manual' | 'weekly' | 'monthly' | 'payday';

export type Jar = {
  id: string;
  name: string;
  icon: string;
  target_paise: number;
  target_date: string | null;
  account_id: string;
  method: JarMethod;
  contribution_paise: number | null;
  next_contribution_on: string | null;
  status: 'active' | 'paused' | 'complete' | 'archived';
  /** What the card shows. */
  state: 'active' | 'paused' | 'complete' | 'date_passed';
  saved_paise: number;
  remaining_paise: number;
  progress: number;
  suggested_monthly_paise: number | null;
  /** "A little behind" (suggestion 17). */
  behind: boolean;
  /** A suggested contribution is waiting for approval. */
  contribution_due: boolean;
  /** How much more this account's jars hold than the account has; 0 when fine. */
  account_short_paise: number;
  celebrated: boolean;
  created_at: string;
};

export type Jars = { total_saved_paise: number; count: number; jars: Jar[] };

export type JarMove = {
  id: string;
  jar_id: string;
  amount_paise: number;
  account_id: string;
  occurred_on: string;
  note: string | null;
  auto: boolean;
  created_at: string;
  deleted: boolean;
};

export type JarDetail = { jar: Jar; moves: JarMove[] };

export type JarInput = {
  name: string;
  icon: string;
  target_paise: number;
  target_date: string | null;
  account_id: string;
  method: JarMethod;
  contribution_paise: number | null;
};

// P3: shared money (spec 5 and 8) ---------------------------------------------------

export type PersonSettleInput = {
  client_key: string;
  person: string;
  /** They paid the user (reduces money lent); otherwise the user paid them. */
  from_them: boolean;
  amount_paise: number;
  account_id: string;
  occurred_on: string;
  /** Record more than is open; the rest becomes an entry the other way. */
  allow_over?: boolean;
};

export type Group = {
  id: string;
  name: string;
  icon: string;
  archived: boolean;
  /** Positive: owed to the user. Negative: the user owes. */
  my_balance_paise: number;
  member_count: number;
  created_at: string;
  /** Khata K2: Settle up as the fewest payments (true) or who owes whom. */
  simplify?: boolean;
};

export type Groups = { owed_to_you_paise: number; you_owe_paise: number; groups: Group[] };

export type GroupMember = {
  id: string;
  name: string;
  is_me: boolean;
  removed: boolean;
  balance_paise: number;
  /** Khata S2: someone uses this name on the web. */
  linked?: boolean;
};

export type GroupSplit = 'equal' | 'exact' | 'shares';

export type GroupExpense = {
  id: string;
  description: string;
  category: string;
  amount_paise: number;
  paid_by: string;
  split: GroupSplit;
  shares: Record<string, number>;
  /** By shares: each member's weight. */
  weights?: Record<string, number>;
  my_share_paise: number;
  occurred_on: string;
  note: string | null;
  account_id: string | null;
  created_at: string;
};

export type GroupSettlement = {
  id: string;
  from_member: string;
  to_member: string;
  amount_paise: number;
  occurred_on: string;
  note: string | null;
  account_id: string | null;
  created_at: string;
};

export type GroupDetail = {
  group: Group;
  members: GroupMember[];
  settle_up: { from_member: string; to_member: string; amount_paise: number }[];
  expenses: GroupExpense[];
  settlements: GroupSettlement[];
};

export type GroupExpenseInput = {
  client_key: string;
  description: string;
  category: string;
  amount_paise: number;
  paid_by: string;
  split: GroupSplit;
  participants: string[];
  shares: Record<string, number>;
  weights?: Record<string, number>;
  occurred_on: string;
  note?: string | null;
  account_id?: string | null;
};

export type GroupSettlementInput = {
  client_key: string;
  from_member: string;
  to_member: string;
  amount_paise: number;
  occurred_on: string;
  note?: string | null;
  account_id?: string | null;
};

// P4: intelligence (spec 3, 4.9, 4.10) -------------------------------------------------

export type NoteKind = 'due_soon' | 'pending' | 'category_up' | 'jar_milestone' | 'streak';
/** Numbers only: the app writes the words, so hidden amounts stay hidden. */
export type Note = { key: string; kind: NoteKind; params: Record<string, any>; details: Record<string, any> };
export type NoteResponse = { getting_to_know: boolean; note: Note | null };

/** Ask CUE. Amounts in text and lines are {{₹<paise>}} tokens. A draft is never saved by itself. */
export type AskDraft = {
  type: 'expense' | 'income' | 'transfer' | 'lend' | 'borrow';
  amount_paise: number;
  category?: string;
  description?: string | null;
  account_id?: string | null;
  to_account_id?: string | null;
  person?: string;
  occurred_on: string;
};
export type AskReply = {
  kind: 'answer' | 'draft' | 'help';
  text: string;
  lines: string[];
  draft: AskDraft | null;
  suggestions: string[];
};

export type MerchantCategory = { merchant: string; kind: 'expense' | 'income'; category: string };

// Khata K2: splitting with one person, and a person's history ---------------------------

export type SplitMethod = 'equal' | 'theirs' | 'shares';

export type SplitInput = {
  client_key: string;
  person: string;
  description: string;
  category: string;
  amount_paise: number;
  paid_by_me: boolean;
  method: SplitMethod;
  their_share_paise?: number | null;
  my_weight?: number | null;
  their_weight?: number | null;
  /** Needed when the user paid. */
  account_id?: string | null;
  occurred_on: string;
  note?: string | null;
};

export type Split = {
  id: string;
  client_key: string;
  person: string;
  description: string;
  category: string;
  amount_paise: number;
  paid_by_me: boolean;
  method: SplitMethod;
  my_share_paise: number;
  their_share_paise: number;
  my_weight: number | null;
  their_weight: number | null;
  account_id: string | null;
  occurred_on: string;
  note: string | null;
  khata_entry_id: string | null;
  created_at: string;
};

export type HistoryKind =
  | 'lend'
  | 'borrow'
  | 'paid_you'
  | 'you_paid'
  | 'split'
  | 'group_expense'
  | 'group_settlement'
  | 'reminded';

/** One row of a person's history. Numbers only: the app writes the words. */
export type HistoryItem = {
  kind: HistoryKind;
  occurred_on: string;
  amount_paise: number;
  /** Personal rows: the change to what they owe you, and the personal balance after it. */
  delta_paise?: number | null;
  balance_paise?: number | null;
  account_name?: string | null;
  due_on?: string | null;
  note?: string | null;
  khata_entry_id?: string | null;
  split_id?: string | null;
  description?: string | null;
  paid_by_me?: boolean | null;
  my_share_paise?: number | null;
  their_share_paise?: number | null;
  group_id?: string | null;
  group_name?: string | null;
  group_icon?: string | null;
  group_expense_id?: string | null;
  /** Reminder rows (K3). */
  tone?: ReminderTone | null;
  channel?: ReminderChannel | null;
};

export type PersonDetail = {
  person: KhataPerson;
  history: HistoryItem[];
  /** K3: the last reminder sent, and its tone (suggested next time). */
  last_reminded_at?: string | null;
  tone?: ReminderTone | null;
};

// Khata K3: reminders and group activity ------------------------------------------------

export type ReminderTone = 'light' | 'clear' | 'group';
export type ReminderChannel = 'whatsapp' | 'sms';
export type ReminderInput = { person: string; tone: ReminderTone; channel: ReminderChannel };

export type GroupActivity = {
  at: string;
  action: 'added' | 'edited' | 'deleted' | 'restored';
  subject: 'expense' | 'settlement';
  subject_id: string | null;
  description: string | null;
  amount_paise: number | null;
  before_description: string | null;
  before_amount_paise: number | null;
  from_member: string | null;
  to_member: string | null;
  /** Khata S2: the member who did it on the web; null when the creator did. */
  by_member?: string | null;
};

// Khata S1: shared links ------------------------------------------------------------------

export type LinkTarget = { scope: 'person'; person: string } | { scope: 'group'; groupId: string };

export type ShareLink = {
  id: string;
  scope: 'person' | 'group';
  person: string | null;
  group_id: string | null;
  url: string;
  created_at: string;
};

/**
 * Something someone did on a link: "I've paid" (waits for Confirm) or a note.
 * Khata S2: someone asking to join a group on the web, or an expense or payment
 * they added there that your money moved through (pick the account).
 */
export type LinkResponse = {
  id: string;
  kind: 'paid' | 'wrong' | 'join' | 'account';
  scope: 'person' | 'group';
  person: string | null;
  group_id: string | null;
  group_name: string | null;
  from_member: string | null;
  to_member: string | null;
  amount_paise: number | null;
  note: string | null;
  expense_id?: string | null;
  settlement_id?: string | null;
  created_at: string;
};
