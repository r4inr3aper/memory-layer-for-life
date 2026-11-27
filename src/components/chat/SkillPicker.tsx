/**
 * SkillPicker: the skills, above the composer. Opens when the message starts with a slash
 * or from the slash button, and narrows as the user types.
 *
 * Built ahead of time and kept mounted: drawing a dozen vector glyphs takes longer than a
 * tap can wait, so opening only animates what already exists, on the UI thread. It grows
 * out of the corner nearest the slash button, the way an iOS menu grows from what opened it.
 */

import { AppText, IconButton, IconTile } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Elevation, Hairline, Motion, Radius, continuous } from '@/constants/theme';
import type { Skill } from '@/lib/api/types';
import { skillGlyph } from '@/lib/skills';
import { Add01Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import React, { memo, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

// Four rows and part of a fifth: the cut-off row says the list scrolls. Less on a short
// phone, so the title bar and the list both fit above the keyboard.
const MAX_LIST_HEIGHT = 268;
const LIST_HEIGHT_SHARE = 0.3;

const OPEN = { duration: Motion.duration.small + 40, easing: Motion.easeOut };
const CLOSE = { duration: Motion.duration.press, easing: Motion.easeOut };

export interface SkillPickerProps {
  visible: boolean;
  /** What to show while open; empty while closed. */
  skills: Skill[];
  /** Every skill: what stays built while closed. */
  catalog: Skill[];
  onSelect: (skill: Skill) => void;
  onRequest: () => void;
  onClose: () => void;
}

function SkillPickerBase({
  visible,
  skills,
  catalog,
  onSelect,
  onRequest,
  onClose,
}: SkillPickerProps) {
  const styles = useStyles();
  const Colors = usePalette();
  const { height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const listRef = useRef<ComponentRef<typeof ScrollView>>(null);

  // Rows filtered out are hidden, not removed, so typing never rebuilds them, and closing
  // keeps what was shown until it has faded.
  const [shown, setShown] = useState<Skill[]>(skills);
  if (visible && skills !== shown) {
    setShown(skills);
  }
  const shownSlugs = new Set((shown.length > 0 ? shown : catalog).map((skill) => skill.slug));

  useEffect(() => {
    progress.set(withTiming(visible ? 1 : 0, visible ? OPEN : CLOSE));
    // Every opening starts at the most useful skills, wherever the last one was left.
    if (visible) listRef.current?.scrollTo({ y: 0, animated: false });
  }, [progress, visible]);

  const cardStyle = useAnimatedStyle(() => {
    const value = progress.get();
    return reducedMotion
      ? { opacity: value }
      : {
          opacity: value,
          transform: [{ translateY: (1 - value) * 10 }, { scale: 0.95 + value * 0.05 }],
        };
  });

  const listHeight = Math.min(MAX_LIST_HEIGHT, Math.round(height * LIST_HEIGHT_SHARE));

  return (
    <Animated.View
      testID="skill-picker"
      aria-hidden={!visible}
      style={[styles.card, continuous, cardStyle]}>
      {/* Clipped inside, so the card's own shadow is not. */}
      <View style={styles.clip}>
        <View style={styles.titleBar}>
          <IconButton
            icon={Add01Icon}
            variant="tinted"
            size={30}
            iconSize={15}
            onPress={onRequest}
            accessibilityLabel="Request a skill"
          />
          <AppText variant="subheadline" weight="600">
            Skills
          </AppText>
          <IconButton
            icon={Cancel01Icon}
            variant="filled"
            size={30}
            iconSize={13}
            color={Colors.secondaryLabel}
            onPress={onClose}
            accessibilityLabel="Close skills"
          />
        </View>
        <ScrollView
          ref={listRef}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={{ maxHeight: listHeight }}>
          {catalog.map((skill, index) => (
            <SkillRow
              key={skill.slug}
              skill={skill}
              isHidden={!shownSlugs.has(skill.slug)}
              isLast={index === catalog.length - 1}
              onSelect={onSelect}
            />
          ))}
        </ScrollView>
      </View>
    </Animated.View>
  );
}

export const SkillPicker = memo(SkillPickerBase);

const SkillRow = memo(function SkillRow({
  skill,
  isHidden,
  isLast,
  onSelect,
}: {
  skill: Skill;
  isHidden: boolean;
  isLast: boolean;
  onSelect: (skill: Skill) => void;
}) {
  const styles = useStyles();
  const [pressed, setPressed] = useState(false);
  const glyph = skillGlyph(skill.icon);
  return (
    <Pressable
      onPress={() => onSelect(skill)}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      accessibilityRole="button"
      accessibilityLabel={`${skill.title}. ${skill.tagline}`}
      accessibilityHint="Turns this skill on for your message"
      style={[styles.row, pressed && styles.rowPressed, isHidden && styles.rowHidden]}>
      <IconTile icon={glyph.icon} color={glyph.color} />
      <View style={[styles.rowText, !isLast && styles.separator]}>
        <AppText variant="body" weight="600">
          {skill.title}
        </AppText>
        <AppText variant="footnote" color="secondary">
          {skill.tagline}
        </AppText>
      </View>
    </Pressable>
  );
});

const useStyles = makeStyles((Colors) => StyleSheet.create({
  card: {
    marginBottom: 8,
    borderRadius: Radius.lg,
    backgroundColor: Colors.secondaryGroupedBackground,
    transformOrigin: '10% 100%',
    ...Elevation.floating,
  },
  clip: {
    overflow: 'hidden',
    borderRadius: Radius.lg,
  },
  titleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 8,
    borderBottomWidth: Hairline,
    borderBottomColor: Colors.separator,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 12,
  },
  rowPressed: {
    backgroundColor: Colors.cellPressed,
  },
  rowHidden: {
    display: 'none',
  },
  rowText: {
    flex: 1,
    minHeight: 56,
    justifyContent: 'center',
    paddingRight: 12,
    paddingVertical: 8,
  },
  separator: {
    borderBottomWidth: Hairline,
    borderBottomColor: Colors.separator,
  },
}));

export default SkillPicker;
