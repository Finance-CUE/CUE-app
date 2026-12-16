import { Platform } from 'react-native';

import { appVersion } from '@/features/events/tracker';
import { api } from '@/lib/api';

export type Consent = { version: string; given: boolean; given_at: string | null };

export async function fetchConsent(): Promise<Consent> {
  const result = await api.get<Consent>('/privacy/consent');
  return result.data;
}

export async function giveConsent(version: string): Promise<void> {
  await api.post('/privacy/consent', { version, platform: Platform.OS, app_version: appVersion() });
}

/** A ten-minute link the browser opens to save the file. */
export async function fetchExportLink(): Promise<{ url: string; expires_at: string }> {
  const result = await api.post<{ url: string; expires_at: string }>('/privacy/export-link');
  return result.data;
}
