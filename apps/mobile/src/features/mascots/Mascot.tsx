import { memo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { mascotLabel, mascotXml, type MascotVariant } from './mascots';

/**
 * An archetype's mascot (v1.4.0.1). `full` is the animal in its halo and orb;
 * `animal` is the animal alone, for small spots. Draws nothing for an unknown
 * archetype, so it's safe before a result exists.
 */
export const Mascot = memo(function Mascot({
  slug,
  size,
  variant = 'full',
  name,
}: {
  slug: string | null | undefined;
  size: number;
  variant?: MascotVariant;
  /** The archetype's name, for the screen reader label. */
  name?: string;
}) {
  const xml = mascotXml(slug, variant);
  if (!xml) return null;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={mascotLabel(slug, name)} style={{ width: size, height: size }}>
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
});

/**
 * The quiet way to show a mascot (v1.4.0.1): the animal alone in a plain
 * circle, like a profile avatar beside the archetype's name.
 */
export const MascotAvatar = memo(function MascotAvatar({
  slug,
  size,
  background,
  name,
}: {
  slug: string | null | undefined;
  size: number;
  /** The circle: the archetype's soft tint, or translucent white on a gradient. */
  background: string;
  name?: string;
}) {
  const xml = mascotXml(slug, 'animal');
  if (!xml) return null;
  const inner = Math.round(size * 0.62);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={mascotLabel(slug, name)}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: background,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <SvgXml xml={xml} width={inner} height={inner} />
    </View>
  );
});
