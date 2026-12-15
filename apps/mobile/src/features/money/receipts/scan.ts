import * as ImagePicker from 'expo-image-picker';

import { toISODate } from '../dates';
import { readReceipt, type ReceiptRead } from './model';

export type Scan = { uri: string; read: ReceiptRead } | { error: string } | null;

type Extractor = { isSupported: boolean; extractTextFromImage: (uri: string) => Promise<string[]> };

/** The on-device text reader (ML Kit on Android). Missing in Expo Go, so loaded lazily. */
function extractor(): Extractor | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-text-extractor') as Extractor;
    return mod.isSupported ? mod : null;
  } catch {
    return null;
  }
}

/**
 * Take or pick a receipt photo and read it on the phone. The photo stays on the
 * phone (P5 decision): only the amount, shop and date go into the form, and
 * nothing is saved until the user taps Save. Null when the user cancels.
 */
export async function scanReceipt(source: 'camera' | 'library'): Promise<Scan> {
  const reader = extractor();
  if (!reader) return { error: 'Reading receipts needs the CUE app from the APK, not Expo Go.' };
  const perm =
    source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return { error: source === 'camera' ? 'Camera access is off for CUE.' : 'Photo access is off for CUE.' };
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.[0]) return null;
  const uri = result.assets[0].uri;
  try {
    const lines = await reader.extractTextFromImage(uri);
    return { uri, read: readReceipt(lines, toISODate(new Date())) };
  } catch {
    return { error: "CUE couldn't read that photo. Try again in good light, or type the entry." };
  }
}
