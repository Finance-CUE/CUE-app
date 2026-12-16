/**
 * The data notice (v1.4 PRIV-01). DRAFT for review before it reaches testers:
 * the wording is plain-language and has not been checked by a lawyer yet.
 *
 * Changing the text means a new version here AND CONSENT_VERSION in the
 * backend (app/features/privacy/router.py), so everyone is asked again.
 */
export const NOTICE_VERSION = '2026-12-v1';

export const NOTICE_TITLE = 'Your data, plainly';

export const NOTICE_POINTS: { title: string; body: string }[] = [
  {
    title: 'What CUE keeps',
    body: 'The accounts, entries, Khata, groups and assessment answers you add, plus your name, email and phone number for signing in.',
  },
  {
    title: 'How you use the app',
    body: 'Which screens you open and what you do there, like "saved an entry" or how long a screen took to load. Never amounts, names or notes. This helps us fix problems and make CUE better.',
  },
  {
    title: 'Why',
    body: 'To show your money back to you, and to work out things like your patterns and nudges.',
  },
  {
    title: 'What we never do',
    body: "We don't sell your data or show you ads. Receipt photos are read on your phone and never uploaded.",
  },
  {
    title: "You're in control",
    body: 'Download everything from You, then Download my data, at any time. Delete account removes all of it for good.',
  },
];
