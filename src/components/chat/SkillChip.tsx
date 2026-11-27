/**
 * SkillChip: the skill that is on, above the composer, with a way to turn it off. The chip
 * is always visible while a skill shapes the replies, including one Zoop opened itself.
 * A skill just picked also shows prompts to try, which go into the message field.
 */

import { SkillTag } from '@/components/chat/SkillTag';
import { AppText, IconButton, PressableScale } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Motion, Radius, continuous } from '@/constants/theme';
import type { Skill } from '@/lib/api/types';
import { Cancel01Icon } from '@hugeicons/core-free-icons';
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { withTiming, type EntryExitAnimationFunction } from 'react-native-reanimated';
import { usePagerLock } from '@/context/PagerLock';

// The composer's own side padding.
const COMPOSER_PADDING = 12;
const EXAMPLE_MAX_WIDTH = 236;

const ARRIVAL = { duration: Motion.duration.small, easing: Motion.easeOut };
const chipEntering: EntryExitAnimationFunction = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 6 }] },
    animations: {
      opacity: withTiming(1, ARRIVAL),
      transform: [{ translateY: withTiming(0, ARRIVAL) }],
    },
  };
};

export interface SkillChipProps {
  skill: Skill;
  /** Prompts to try. Hidden once the user has started typing. */
  showExamples: boolean;
  /** Off while a reply runs: the reply may still be using the skill. */
  canRemove: boolean;
  onRemove: () => void;
  onPickExample: (prompt: string) => void;
}

export function SkillChip({
  skill,
  showExamples,
  canRemove,
  onRemove,
  onPickExample,
}: SkillChipProps) {
  const styles = useStyles();
  const pagerLock = usePagerLock();
  const Colors = usePalette();
  const extras = skill.apps.length > 0 ? `Best with ${skill.apps.join(' or ')}` : null;

  return (
    <Animated.View entering={chipEntering} style={styles.container}>
      <View style={styles.header}>
        <SkillTag title={skill.title} icon={skill.icon} style={styles.tag}>
          {canRemove ? (
            <IconButton
              icon={Cancel01Icon}
              variant="plain"
              size={22}
              iconSize={12}
              color={Colors.secondaryLabel}
              onPress={onRemove}
              accessibilityLabel={`Turn off ${skill.title}`}
            />
          ) : null}
        </SkillTag>
        {showExamples && extras ? (
          <AppText variant="caption1" color="secondary" style={styles.extras}>
            {extras}
          </AppText>
        ) : null}
      </View>

      {showExamples ? (
        <ScrollView
          {...pagerLock}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.examplesScroll}
          contentContainerStyle={styles.examples}>
          {skill.examples.map((example) => (
            <PressableScale
              key={example}
              onPress={() => onPickExample(example)}
              accessibilityRole="button"
              accessibilityHint="Puts this prompt in your message"
              style={[styles.example, continuous]}>
              {/* Wraps instead of truncating: a prompt you cannot read is no use. */}
              <AppText variant="footnote">{example}</AppText>
            </PressableScale>
          ))}
        </ScrollView>
      ) : null}
    </Animated.View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  container: {
    marginBottom: 8,
    gap: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tag: {
    flexShrink: 1,
  },
  extras: {
    flexShrink: 1,
  },
  // Past the composer's padding, so cards scroll off the edge of the screen and are not
  // clipped short of it.
  examplesScroll: {
    flexGrow: 0,
    marginHorizontal: -COMPOSER_PADDING,
  },
  examples: {
    gap: 8,
    paddingHorizontal: COMPOSER_PADDING,
  },
  // The width that shows the longest allowed example on two lines, with the next card
  // still in view to say the row scrolls.
  example: {
    justifyContent: 'center',
    maxWidth: EXAMPLE_MAX_WIDTH,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
    backgroundColor: Colors.chatCard,
  },
}));

export default SkillChip;
