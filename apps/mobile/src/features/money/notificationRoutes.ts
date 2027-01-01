/**
 * v1.4 P2: every push opens the screen it names. The server sends a short
 * code; this turns it into a route. Unknown codes open nothing new (the app
 * just comes forward), so an older app never lands on a missing screen.
 */
export type NotificationRoute = { href: string; tab: boolean };

const SCREENS: Record<string, NotificationRoute> = {
  log: { href: '/today?log=expense', tab: true },
  today: { href: '/today', tab: true },
  insights: { href: '/insights', tab: true },
  dues: { href: '/dues', tab: false },
  jars: { href: '/jars', tab: false },
  expenses: { href: '/expenses', tab: false },
  transactions: { href: '/transactions', tab: false },
};

export function routeFor(screen: string | null): NotificationRoute | null {
  if (!screen) return null;
  if (SCREENS[screen]) return SCREENS[screen];
  const colon = screen.indexOf(':');
  if (colon <= 0) return null;
  const kind = screen.slice(0, colon);
  const value = screen.slice(colon + 1);
  if (!value) return null;
  if (kind === 'jar') return { href: `/jar/${encodeURIComponent(value)}`, tab: false };
  if (kind === 'person') return { href: `/person/${encodeURIComponent(value)}`, tab: false };
  return null;
}
