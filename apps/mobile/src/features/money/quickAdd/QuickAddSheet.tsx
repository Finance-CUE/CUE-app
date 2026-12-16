import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { COLORS, HEADING_FONT, FONT, useDashboardTheme } from '@/features/money/palette';
import { newClientKey } from '../accounts';
import { CameraIcon, ClockIcon, InIcon, KhataIcon, MicIcon, OutIcon, RupeeIcon, SavingsIcon, SparkleIcon, SwapIcon } from '../components/icons';
import { ChipRow, PrimaryButton, TextField } from '../components/ui';
import { daysBefore, parseDisplayDate, toDisplayDate, toISODate } from '../dates';
import { formatRupees as plainRupees, paiseToInput, parseRupeesToPaise } from '../format';
import {
  useAddScheduled,
  useAddSplit,
  useAddTransaction,
  useKhataPeople,
  useMerchantCategories,
  useTransactions,
  useUpdateTransaction,
} from '../hooks';
import { learnedCategory } from '../insights/merchant';
import { needsNameChoice } from '../k3';
import { useRupees } from '../privacy';
import type { Account, EntryInput, EntrySource, LedgerTxn, Split } from '../types';
import { NAME_CHOICE_ERROR } from '../sheets/NameMatch';
import { EMPTY_SPLIT, SplitFields, type SplitState } from '../sheets/SplitFields';
import { splitErrors, splitLine, splitShares } from '../splits';
import { canQueue, isOffline, pendingTxn } from '../offline/model';
import { useOutbox } from '../offline/outbox';
import { rememberReceipt } from '../receipts/store';
import { FieldError, FormError, Sheet, useGuardedSubmit } from '../sheets/Sheet';
import {
  categoryName,
  defaultAccountId,
  defaultToAccountId,
  EXPENSE_CATEGORIES,
  type EntryKind,
  hasInput,
  INCOME_CATEGORIES,
  lowBalanceNote,
  nextRepeatDate,
  QUICK_AMOUNTS,
  REPEAT_OPTIONS,
  type RepeatChoice,
  scheduleKindFor,
  smartDefaults,
  suggestExpenseCategory,
  suggestIncomeCategory,
  validate,
} from './model';
import { track } from '@/features/events/tracker';

export type QuickAddChoice = EntryKind | null;
/** What the caller needs after a save: the entry (for Undo) and any low-balance note. */
export type Saved = {
  txn: LedgerTxn | null;
  kind: EntryKind;
  lowNote: string | null;
  accountId: string;
  edited: boolean;
  /** A future date: saved as a scheduled payment due then, not as an entry. */
  scheduledFor?: string;
  /** No connection: saved on the phone, to sync later ("Will sync"). */
  queued?: boolean;
  /** Khata K2: saved as a split with one person; Undo deletes the split. */
  split?: Split;
};
/** edit: change an entry. duplicate: a new one like it, dated today's selection. draft: Ask CUE's
 * filled form, keeping its date; nothing is saved until Save. */
export type Seed = {
  mode: 'edit' | 'duplicate' | 'draft';
  txn: LedgerTxn;
  /** A receipt photo on this phone (never uploaded). */
  receiptUri?: string;
  /** A draft's origin: Ask CUE (typed), voice or a receipt. */
  origin?: EntrySource;
};

const TITLES: Record<EntryKind, string> = { expense: 'Expense', income: 'Income', transfer: 'Transfer' };
const SAVE_ERROR = 'Not saved. Check your connection and try again.';

type DateChoice = 'today' | 'yesterday' | 'other';
const DATE_OPTIONS: { value: DateChoice; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'other', label: 'Another day' },
];

/**
 * The floating + opens this one sheet (spec Quick Add): Expense, Income and
 * Transfer on the ledger; Subscription opens the scheduled payment form; Lend /
 * Borrow opens Khata until P3. More options holds notes, Recurring and (K2)
 * Split with someone, which saves my share as spending and the rest as a loan. A new
 * expense or income dated after today becomes a scheduled payment (suggestion 6).
 */
export function QuickAddSheet({
  visible,
  initial,
  accounts,
  defaultDate,
  presetAccountId,
  seed = null,
  onClose,
  onSaved,
  onLendBorrow,
  onGroupExpense,
  onSettlement,
  onAsk,
  onVoice,
  onReceipt,
  onSubscription,
  onGoalJar,
}: {
  visible: boolean;
  initial: QuickAddChoice;
  accounts: Account[];
  /** The date selected on Today, so backdating is one tap. */
  defaultDate: string;
  /** e.g. "Add it as an expense instead" from Update balance. */
  presetAccountId?: string | null;
  /** Edit an entry (any date), or Duplicate it into a new one. */
  seed?: Seed | null;
  onClose: () => void;
  onSaved: (saved: Saved) => void;
  /** Lend and Borrow tiles; hidden when not given. */
  onLendBorrow?: (direction: 'lent' | 'borrowed') => void;
  /** P3: Group Expense and Settlement tiles; hidden when not given. */
  onGroupExpense?: () => void;
  onSettlement?: () => void;
  /** The chips under the grid (spec Quick Add secondary row): Voice entry, Ask CUE, Attach receipt. */
  onAsk?: () => void;
  onVoice?: () => void;
  onReceipt?: () => void;
  onSubscription: () => void;
  /** The Goal Jar tile (P2); hidden when not given. */
  onGoalJar?: () => void;
}) {
  const formatRupees = useRupees();
  const theme = useDashboardTheme();
  const [kind, setKind] = useState<QuickAddChoice>(null);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [pickedCategory, setPickedCategory] = useState<string | null>(null);
  const [pickedAccount, setPickedAccount] = useState<string | null>(null);
  const [pickedTo, setPickedTo] = useState<string | null>(null);
  const [dateChoice, setDateChoice] = useState<DateChoice>('today');
  const [otherDate, setOtherDate] = useState('');
  const [note, setNote] = useState('');
  const [more, setMore] = useState(false);
  const [repeat, setRepeat] = useState<RepeatChoice | null>(null);
  const [nextText, setNextText] = useState('');
  const [variable, setVariable] = useState(false);
  const [splitOn, setSplitOn] = useState(false);
  const [split, setSplit] = useState<SplitState>(EMPTY_SPLIT);
  const [tried, setTried] = useState(false);
  const [clientKey, setClientKey] = useState(newClientKey);
  const saved = useRef<LedgerTxn | null>(null);
  const create = useAddTransaction();
  const update = useUpdateTransaction();
  const schedule = useAddScheduled();
  const addSplit = useAddSplit();
  const editing = seed?.mode === 'edit' ? seed.txn : null;
  const receiptUri = seed?.receiptUri ?? null;
  const mutation = editing ? update : create;
  const pending = mutation.isPending || schedule.isPending || addSplit.isPending;
  // Offline (spec section 7): a new entry that can't reach the server waits on the phone.
  const createOrQueue = async (input: EntryInput): Promise<LedgerTxn> => {
    try {
      return await create.mutateAsync(input);
    } catch (err) {
      if (!isOffline(err) || !canQueue(input)) throw err;
      useOutbox.getState().add(input);
      return pendingTxn({ input, queuedAt: new Date().toISOString() });
    }
  };
  const { run, error } = useGuardedSubmit(visible, SAVE_ERROR);

  // A year of entries, for smart defaults and the last account used per type.
  const today = new Date();
  const todayISO = toISODate(today);
  const history = useTransactions(daysBefore(today, 365), todayISO, visible).data ?? [];
  const rules = useMerchantCategories(visible).data ?? [];
  const known = (useKhataPeople(todayISO).data?.people ?? []).map((p) => p.name);
  const open = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);

  // When the sheet opened: entry_saved says how long it took (v1.4 event log).
  const openedAt = useRef(Date.now());
  // Seed the form each time the sheet opens, never while the user is typing.
  useEffect(() => {
    if (!visible) return;
    const from = seed?.txn ?? null;
    setKind(from ? (from.type as EntryKind) : initial);
    setAmount(from ? paiseToInput(from.amount_paise) : '');
    setDescription(from?.description ?? '');
    setPickedCategory(from?.category ?? null);
    setPickedAccount(from?.account_id ?? presetAccountId ?? null);
    setPickedTo(from?.to_account_id ?? null);
    // Editing keeps the entry's date; a duplicate is new, so it takes Today's selected date.
    const wanted = (seed?.mode === 'edit' || seed?.mode === 'draft') && from ? from.occurred_on : defaultDate;
    // A future date selected on Today stays: the entry becomes a scheduled payment.
    const start = wanted > todayISO && (seed?.mode === 'edit' || initial === 'transfer') ? todayISO : wanted;
    setDateChoice(start === todayISO ? 'today' : start === daysBefore(new Date(), 1) ? 'yesterday' : 'other');
    setOtherDate(toDisplayDate(start));
    setNote(from?.note ?? '');
    setMore(Boolean(from?.note));
    setRepeat(null);
    setNextText('');
    setVariable(false);
    setSplitOn(false);
    setSplit(EMPTY_SPLIT);
    setTried(false);
    setClientKey(newClientKey());
    openedAt.current = Date.now();
    track('log_sheet_opened', {
      entry_point:
        seed?.mode === 'draft' ? (seed.origin ?? 'ask') : seed ? seed.mode : presetAccountId ? 'account' : 'quick_add',
    });
    // defaultDate and todayISO are read only when the sheet opens.
  }, [visible, initial, presetAccountId, seed]);

  const paise = parseRupeesToPaise(amount);
  const defaults = kind && kind !== 'transfer' ? smartDefaults(history, kind, description) : null;
  const suggested =
    kind === 'expense' ? suggestExpenseCategory(description) : kind === 'income' ? suggestIncomeCategory(description) : null;
  // A manual pick wins; then "Always put Zepto in Groceries" (suggestion 18); then a past
  // entry with the same description; then the keyword suggestion.
  const learned = kind === 'expense' || kind === 'income' ? learnedCategory(rules, description, kind) : null;
  const category = pickedCategory ?? learned ?? defaults?.category ?? suggested;
  const openIds = new Set(open.map((a) => a.id));
  const fromDefault = defaults?.accountId && openIds.has(defaults.accountId) ? defaults.accountId : null;
  const accountId = (pickedAccount && openIds.has(pickedAccount) ? pickedAccount : null) ??
    fromDefault ??
    (kind ? defaultAccountId(open, history, kind) : null);
  const toAccountId = pickedTo && openIds.has(pickedTo) ? pickedTo : defaultToAccountId(open, accountId);
  const date =
    dateChoice === 'today' ? todayISO : dateChoice === 'yesterday' ? daysBefore(today, 1) : parseDisplayDate(otherDate);
  // Split with someone (K2): a new expense only, never scheduled.
  const splitting = splitOn && kind === 'expense' && !editing;
  const future = !splitting && !editing && kind !== 'transfer' && date !== null && date > todayISO;
  // v1.4 event log: entry_saved for a new entry (never amounts or text, only codes).
  const savedEvent = (type: string, queued: boolean, scheduled = false) =>
    track('entry_saved', {
      type,
      backdated: date !== null && date < todayISO,
      seconds: Math.round((Date.now() - openedAt.current) / 1000),
      had_note: note.trim().length > 0,
      source: seed?.mode === 'draft' ? (seed.origin ?? 'ask') : 'quick_add',
      queued,
      scheduled,
    });
  const nextOn = repeat ? (nextText ? parseDisplayDate(nextText) : date ? nextRepeatDate(date, repeat) : null) : null;
  const baseErrors = kind
    ? validate({ kind, amountPaise: paise, description, category, accountId, toAccountId, date }, todayISO, !editing)
    : {};
  const errors: typeof baseErrors & { next?: string; person?: string; split?: string } = { ...baseErrors };
  const theirSharePaise = split.method === 'theirs' ? parseRupeesToPaise(split.theirShare) : null;
  const shares = splitting && paise ? splitShares(paise, split.method, split.paidByMe, theirSharePaise, split.myWeight, split.theirWeight) : null;
  if (splitting) {
    // Their paying moves none of my accounts, so the account isn't asked for.
    const se = splitErrors({ person: split.person, paidByMe: split.paidByMe, accountId, date }, todayISO);
    if (!split.paidByMe) delete errors.account;
    if (se.person) errors.person = se.person;
    else if (needsNameChoice(split.person, known, split.confirmed)) errors.person = NAME_CHOICE_ERROR;
    if (se.account) errors.account = se.account;
    if (se.date) errors.date = se.date;
    if (shares && 'error' in shares) errors.split = shares.error;
  }
  if (repeat && !future && !splitting) {
    if (!nextOn) errors.next = 'Enter the next date as DD/MM/YYYY.';
    else if (date && nextOn <= date) errors.next = 'The next date must be after this one.';
  }
  const show = (field: keyof typeof errors) => (tried ? errors[field] : undefined);

  const close = () => {
    if (kind && hasInput(amount, description, note) && !pending) {
      Alert.alert('Discard this entry?', undefined, [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: onClose },
      ]);
      return;
    }
    onClose();
  };

  const save = () => {
    setTried(true);
    if (!kind || Object.keys(errors).length > 0 || paise === null || !date) return;
    const account = open.find((a) => a.id === accountId);
    // An edit's old amount is already in the balance, so the note would mislead.
    const lowNote = kind === 'income' || editing ? null : lowBalanceNote(account, paise, formatRupees);
    const text = description.trim();
    const transfer = kind === 'transfer';
    if (splitting && shares && !('error' in shares)) {
      let made: Split | null = null;
      void run(
        async () => {
          made = await addSplit.mutateAsync({
            client_key: clientKey,
            today: todayISO,
            person: split.person.trim(),
            description: text || categoryName(category),
            category: category ?? 'other',
            amount_paise: paise,
            paid_by_me: split.paidByMe,
            method: split.method,
            their_share_paise: split.method === 'theirs' ? theirSharePaise : null,
            my_weight: split.method === 'shares' ? split.myWeight : null,
            their_weight: split.method === 'shares' ? split.theirWeight : null,
            account_id: split.paidByMe ? accountId : null,
            occurred_on: date,
            note: note.trim() || null,
          });
        },
        () => {
          if (made) {
            track('split_saved', { method: split.method, paid_by_me: split.paidByMe });
            savedEvent('split', false);
            onSaved({ txn: null, kind, lowNote: split.paidByMe ? lowNote : null, accountId: accountId ?? '', edited: false, split: made });
          }
          onClose();
        },
      );
      return;
    }
    if (!accountId) return;
    if (future) {
      // Suggestion 6: it can't touch balances before it happens, so it waits in Coming up.
      void run(
        async () => {
          await schedule.mutateAsync({
            client_key: clientKey,
            today: todayISO,
            kind: scheduleKindFor(kind, category),
            name: text || categoryName(category),
            amount_paise: paise,
            frequency: repeat ?? 'once',
            next_on: date,
            account_id: accountId,
            category,
            variable,
            reminder: true,
          });
        },
        () => {
          savedEvent(kind, false, true);
          onSaved({ txn: null, kind, lowNote: null, accountId, edited: false, scheduledFor: date });
          onClose();
        },
      );
      return;
    }
    void run(
      async () => {
        saved.current = editing
          ? await update.mutateAsync({
              id: editing.id,
              amount_paise: paise,
              account_id: accountId,
              to_account_id: transfer ? toAccountId : null,
              category: transfer ? null : category,
              description: text || null,
              note: note.trim() || null,
              occurred_on: date,
            })
          : await createOrQueue({
              client_key: clientKey,
              type: kind,
              amount_paise: paise,
              account_id: accountId,
              ...(transfer && toAccountId ? { to_account_id: toAccountId } : {}),
              ...(!transfer && category ? { category } : {}),
              ...(text ? { description: text } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
              occurred_on: date,
              ...(repeat && nextOn && !transfer ? { repeat: { frequency: repeat, next_on: nextOn, variable } } : {}),
              source: seed?.mode === 'draft' ? (seed.origin ?? 'ask') : 'quick_add',
            });
      },
      () => {
        if (saved.current) {
          const queued = Boolean((saved.current as { pending?: boolean }).pending);
          if (editing) {
            track('entry_edited', { type: kind, backdated: date < todayISO });
            const after = transfer ? null : category;
            if (editing.category !== after) track('category_changed', { from: editing.category, to: after });
          } else {
            savedEvent(kind, queued);
          }
          onSaved({ txn: saved.current, kind, lowNote: queued ? null : lowNote, accountId, edited: Boolean(editing), queued });
          if (receiptUri && !queued) void rememberReceipt(saved.current.id, receiptUri);
        }
        onClose();
      },
    );
  };

  if (!kind) {
    return (
      <Sheet visible={visible} onClose={onClose} title="Log something" subtitle="What happened?">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Tile label="Expense" icon={<RupeeIcon color={theme.accentText} />} onPress={() => setKind('expense')} />
          <Tile label="Income" icon={<RupeeIcon color={theme.accentText} />} onPress={() => setKind('income')} />
          <Tile label="Transfer" icon={<SwapIcon color={theme.accentText} />} onPress={() => setKind('transfer')} />
          {onLendBorrow ? <Tile label="Lend" icon={<OutIcon color={theme.accentText} />} onPress={() => onLendBorrow('lent')} /> : null}
          {onLendBorrow ? <Tile label="Borrow" icon={<InIcon color={theme.accentText} />} onPress={() => onLendBorrow('borrowed')} /> : null}
          <Tile label="Subscription or bill" icon={<ClockIcon color={theme.accentText} />} onPress={onSubscription} />
          {onGoalJar ? <Tile label="Goal Jar" icon={<SavingsIcon color={theme.accentText} />} onPress={onGoalJar} /> : null}
          {onGroupExpense ? <Tile label="Group Expense" icon={<KhataIcon color={theme.accentText} />} onPress={onGroupExpense} /> : null}
          {onSettlement ? <Tile label="Settlement" icon={<SwapIcon color={theme.accentText} />} onPress={onSettlement} /> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {onVoice ? <SmallChip label="Voice entry" icon={<MicIcon color={theme.accentText} size={16} />} onPress={onVoice} /> : null}
          {onAsk ? <SmallChip label="Ask CUE" icon={<SparkleIcon color={theme.accentText} size={16} />} onPress={onAsk} /> : null}
          {onReceipt ? <SmallChip label="Attach receipt" icon={<CameraIcon color={theme.accentText} size={16} />} onPress={onReceipt} /> : null}
        </View>
        {open.length === 0 ? (
          <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted }}>Add an account on Today first, so CUE knows where the money is.</Text>
        ) : null}
      </Sheet>
    );
  }

  const accountOptions = open.map((a) => ({ value: a.id, label: a.name }));
  const categories = kind === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={editing ? `Edit ${TITLES[kind].toLowerCase()}` : TITLES[kind]}
      tall
      footer={
        <>
          <FormError message={error} />
          <PrimaryButton label={future ? 'Schedule' : 'Save'} onPress={save} disabled={pending} loading={pending} />
          <TouchableOpacity accessibilityRole="button" onPress={close} style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: FONT.medium, fontSize: 15, color: COLORS.muted }}>Cancel</Text>
          </TouchableOpacity>
        </>
      }>
      <AmountField value={amount} onChange={setAmount} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {/* Not masked: what the user is entering stays visible (spec, hidden amounts). */}
        {QUICK_AMOUNTS.map((p) => (
          <Chip key={p} label={plainRupees(p)} onPress={() => setAmount(String(p / 100))} />
        ))}
      </View>
      <FieldError message={show('amount')} />

      {kind !== 'transfer' ? (
        <>
          <TextField
            label={kind === 'income' ? 'Source' : 'Description'}
            value={description}
            onChangeText={setDescription}
            placeholder={kind === 'income' ? 'November salary' : 'Swiggy dinner'}
            maxLength={80}
          />
          <FieldError message={show('description')} />
          <Label>Category</Label>
          <ChipRow options={[...categories]} value={category} onChange={setPickedCategory} />
          <FieldError message={show('category')} />
        </>
      ) : null}

      {splitting && !split.paidByMe ? null : (
        <>
          <Label>{kind === 'income' ? 'Received in' : kind === 'transfer' ? 'From' : 'Paid from'}</Label>
          <ChipRow options={accountOptions} value={accountId} onChange={setPickedAccount} />
          <FieldError message={show('account')} />
        </>
      )}
      {kind === 'transfer' ? (
        <>
          <Label>To</Label>
          <ChipRow options={accountOptions.filter((o) => o.value !== accountId)} value={toAccountId} onChange={setPickedTo} />
          <FieldError message={show('toAccount')} />
        </>
      ) : null}

      <Label>Date</Label>
      <ChipRow options={DATE_OPTIONS} value={dateChoice} onChange={setDateChoice} />
      {dateChoice === 'other' ? (
        <TextField
          label="Date (DD/MM/YYYY)"
          value={otherDate}
          onChangeText={setOtherDate}
          placeholder="DD/MM/YYYY"
          keyboardType="numbers-and-punctuation"
          maxLength={10}
        />
      ) : null}
      <FieldError message={show('date')} />
      {future ? (
        <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.muted, marginTop: -6 }}>
          A future date is saved as a scheduled payment. It shows in Coming up and is spent only when you mark it paid.
        </Text>
      ) : null}

      {more ? (
        <>
          <TextField label="Notes" value={note} onChangeText={setNote} maxLength={120} />
          {kind === 'expense' && !editing ? (
            splitOn ? (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontFamily: FONT.semibold, fontSize: 15, color: COLORS.text }}>Split with someone</Text>
                  <TouchableOpacity accessibilityRole="button" onPress={() => setSplitOn(false)} style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>Don't split</Text>
                  </TouchableOpacity>
                </View>
                <SplitFields
                  value={split}
                  onChange={setSplit}
                  known={known}
                  line={
                    shares
                      ? 'error' in shares
                        ? null
                        : { text: splitLine(shares, split.paidByMe, split.person, open.find((a) => a.id === accountId)?.name ?? null, formatRupees), error: false }
                      : null
                  }
                  errors={{ person: show('person'), split: paise ? errors.split : undefined }}
                />
              </>
            ) : (
              <TouchableOpacity accessibilityRole="button" onPress={() => setSplitOn(true)} style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>Split with someone</Text>
              </TouchableOpacity>
            )
          ) : null}
          {kind !== 'transfer' && !editing && !splitting ? (
            <>
              <Label>Recurring</Label>
              <ChipRow
                options={[{ value: 'none', label: 'One time' }, ...REPEAT_OPTIONS]}
                value={repeat ?? 'none'}
                onChange={(v) => setRepeat(v === 'none' ? null : (v as RepeatChoice))}
              />
              {repeat && !future ? (
                <TextField
                  label={kind === 'income' ? 'Next expected (DD/MM/YYYY)' : 'Next due (DD/MM/YYYY)'}
                  value={nextText || (date ? toDisplayDate(nextRepeatDate(date, repeat)) : '')}
                  onChangeText={setNextText}
                  placeholder="DD/MM/YYYY"
                  keyboardType="numbers-and-punctuation"
                  maxLength={10}
                />
              ) : null}
              <FieldError message={tried ? errors.next : undefined} />
              {repeat ? (
                <>
                  <Label>{kind === 'income' ? 'Fixed or variable' : 'Amount each time'}</Label>
                  <ChipRow
                    options={[
                      { value: 'fixed', label: 'Fixed' },
                      { value: 'variable', label: 'Variable' },
                    ]}
                    value={variable ? 'variable' : 'fixed'}
                    onChange={(v) => setVariable(v === 'variable')}
                  />
                </>
              ) : null}
            </>
          ) : null}
        </>
      ) : (
        <TouchableOpacity accessibilityRole="button" onPress={() => setMore(true)} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONT.semibold, fontSize: 14, color: theme.accentText }}>More options</Text>
        </TouchableOpacity>
      )}
    </Sheet>
  );
}

/** Amount first: a large serif field with ₹ and the number pad open straight away. */
function AmountField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderBottomWidth: 1, borderBottomColor: COLORS.border, paddingBottom: 4 }}>
      <Text style={{ fontSize: 34, color: COLORS.muted, fontFamily: HEADING_FONT }}>₹</Text>
      <TextInput
        accessibilityLabel="Amount"
        autoFocus
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholder="0"
        placeholderTextColor={COLORS.muted}
        style={{ flex: 1, fontSize: 34, color: COLORS.text, fontFamily: HEADING_FONT, paddingVertical: 4 }}
      />
    </View>
  );
}

function Tile({ label, icon, onPress }: { label: string; icon: ReactNode; onPress: () => void }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      activeOpacity={0.7}
      style={{
        width: '31%',
        minHeight: 84,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: COLORS.cardBorder,
        backgroundColor: COLORS.white,
        padding: 8 }}>
      {icon}
      <Text style={{ fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.text, textAlign: 'center' }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Chip({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useDashboardTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: theme.tint, justifyContent: 'center' }}>
      <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: theme.accentText }}>{label}</Text>
    </TouchableOpacity>
  );
}

function SmallChip({ label, icon, onPress }: { label: string; icon: ReactNode; onPress: () => void }) {
  const theme = useDashboardTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: theme.tint }}>
      {icon}
      <Text style={{ fontFamily: FONT.semibold, fontSize: 13, color: theme.accentText }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Label({ children }: { children: string }) {
  return <Text style={{ fontFamily: FONT.medium, fontSize: 13, color: COLORS.muted, marginBottom: -8 }}>{children}</Text>;
}
