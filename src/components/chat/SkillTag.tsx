/**
 * SkillTag: a skill's glyph on a small colored tile, and its name, in a soft capsule. The
 * same object shows on the composer while a skill is on and above the message sent with
 * it, so a skill reads as one thing that moved from one place to the other.
 */

import { AppText } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Radius, continuous } from '@/constants/theme';
import { skillGlyph } from '@/lib/skills';
import { HugeiconsIcon } from '@hugeicons/react-native';
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

const TILE_SIZE = 20;

export interface SkillTagProps {
  title: string;
  /** A glyph key. A skill no longer in the catalog still draws, with the fallback. */
  icon?: string;
  style?: StyleProp<ViewStyle>;
  /** Anything after the name, such as a remove button. */
  children?: React.ReactNode;
  accessibilityLabel?: string;
}

export function SkillTag({ title, icon = '', style, children, accessibilityLabel }: SkillTagProps) {
  const styles = useStyles();
  const Colors = usePalette();
  const glyph = skillGlyph(icon);
  return (
    <View
      style={[styles.tag, continuous, children ? styles.tagWithAction : null, style]}
      accessible={!children}
      accessibilityLabel={accessibilityLabel ?? title}>
      <View style={[styles.tile, continuous, { backgroundColor: glyph.color }]}>
        <HugeiconsIcon icon={glyph.icon} size={13} color={Colors.white} strokeWidth={2.2} />
      </View>
      <AppText variant="footnote" weight="600" style={styles.title}>
        {title}
      </AppText>
      {children}
    </View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    maxWidth: '100%',
    minHeight: 30,
    paddingLeft: 5,
    paddingRight: 11,
    borderRadius: Radius.pill,
    backgroundColor: Colors.chatCard,
  },
  tagWithAction: {
    paddingRight: 4,
  },
  tile: {
    width: TILE_SIZE,
    height: TILE_SIZE,
    borderRadius: TILE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flexShrink: 1,
  },
}));

export default SkillTag;
