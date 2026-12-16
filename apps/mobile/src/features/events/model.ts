/**
 * The event log's pure parts (v1.4 DATA-01): the queue's rules and the
 * clean-up that keeps names, amounts and notes out of every event.
 */

export type EventProps = Record<string, string | number | boolean | null>;

export type QueuedEvent = {
  id: string;
  name: string;
  props: EventProps;
  /** When it happened on the phone (ISO). */
  at: string;
  session: string;
};

/** Oldest events are dropped beyond this, so a long offline spell can't fill the phone. */
export const MAX_QUEUED = 500;
export const BATCH_SIZE = 100;
/** Send as soon as this many are waiting, without waiting for the timer. */
export const SEND_AT = 20;
/** A new session after this long in the background. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

export function enqueueEvent(queue: QueuedEvent[], event: QueuedEvent): QueuedEvent[] {
  const next = [...queue, event];
  return next.length > MAX_QUEUED ? next.slice(next.length - MAX_QUEUED) : next;
}

/** After a batch went through, or was refused for good: everything else stays. */
export function withoutSent(queue: QueuedEvent[], sent: QueuedEvent[]): QueuedEvent[] {
  const ids = new Set(sent.map((e) => e.id));
  return queue.filter((e) => !ids.has(e.id));
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * A request's path as a code: ids and person names replaced, query dropped.
 * "/money/person/Megha/remind?x=1" becomes "/money/person/[name]/remind".
 */
export function endpointCode(url: string | undefined): string {
  if (!url) return 'unknown';
  const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0].replace(/\/api\/v1/, '');
  const parts = path.split('/').map((part, i, all) => {
    if (part === '') return part;
    if (UUID.test(part)) {
      UUID.lastIndex = 0;
      return '[id]';
    }
    UUID.lastIndex = 0;
    // Khata: /khata/people/<name> and /money/person/<name> carry a person's name.
    const before = all[i - 1];
    if (before === 'person' || before === 'people') return '[name]';
    if (/^\d{4}-\d{2}-\d{2}$/.test(part)) return '[date]';
    return /^[A-Za-z0-9_-]{1,40}$/.test(part) ? part : '[x]';
  });
  return parts.join('/').slice(0, 64) || '/';
}

/**
 * A screen's name from expo-router's segments, which keep the route's own
 * placeholders ("person", "[name]"), never the name itself.
 */
export function screenCode(segments: readonly string[]): string {
  const code = segments.filter((s) => s.length > 0).join('/');
  return (code || 'index').slice(0, 64);
}

/** Only short codes, numbers and booleans travel; anything else is dropped here. */
export function safeProps(props: Record<string, unknown> | undefined): EventProps {
  const out: EventProps = {};
  for (const [key, value] of Object.entries(props ?? {})) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) continue;
    if (value === null || typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = Math.round(value * 1000) / 1000;
    else if (typeof value === 'string' && /^[A-Za-z0-9_\-:/.[\]()]{0,64}$/.test(value)) out[key] = value;
  }
  return out;
}
