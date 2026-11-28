import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Which receipt photo on this phone belongs to which entry. Only the photo's
 * local address is kept, on the phone; the photo itself is never uploaded
 * (P5 decision). On another phone or after a reinstall, entries simply have no
 * receipt to show.
 */
const KEY = 'cue.receipts';

async function readAll(): Promise<Record<string, string>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export async function rememberReceipt(txnId: string, uri: string): Promise<void> {
  try {
    const all = await readAll();
    all[txnId] = uri;
    await AsyncStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // The entry is saved either way; only the link to the photo is lost.
  }
}

export async function receiptFor(txnId: string): Promise<string | null> {
  return (await readAll())[txnId] ?? null;
}
