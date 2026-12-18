import { MASCOT_SVGS } from './svgs.ts';

/** Each archetype's signature animal (CUE-archetype-mascots, July 2026 website). */
export const MASCOT_ANIMALS: Record<string, string> = {
  dreamer: 'Swan',
  comfort_spender: 'Bear',
  social_spender: 'Dolphin',
  thrill_chaser: 'Raccoon',
  prepared_one: 'Turtle',
  optimizer: 'Owl',
  outrunner: 'Rabbit',
  curator: 'Fox',
  autopilot: 'Sloth',
  survival_saver: 'Squirrel',
};

export type MascotVariant = 'full' | 'animal';

/**
 * The SVG for an archetype (the app's slugs use "_", the artwork's "-"), or
 * null for an unknown slug or no result yet, so callers show nothing.
 */
export function mascotXml(slug: string | null | undefined, variant: MascotVariant = 'full'): string | null {
  if (!slug) return null;
  return MASCOT_SVGS[slug.replace(/_/g, '-')]?.[variant] ?? null;
}

export function mascotLabel(slug: string | null | undefined, name?: string): string | undefined {
  const animal = slug ? MASCOT_ANIMALS[slug] : undefined;
  if (!animal) return undefined;
  return name ? `${animal}, the ${name.replace(/^The /, '')} mascot` : `${animal} mascot`;
}
