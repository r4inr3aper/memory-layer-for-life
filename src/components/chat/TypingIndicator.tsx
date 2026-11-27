/**
 * TypingIndicator: three dots breathing in a bubble while Zoop works, as in Messages, and
 * in plain words what it is doing when a tool runs. The dots loop on the UI thread as a
 * Reanimated CSS animation, so a busy JavaScript thread cannot make them stutter.
 */

import { AppText } from '@/components/ui';
import { makeStyles } from '@/context/ThemeContext';
import { Motion, continuous } from '@/constants/theme';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { css, useReducedMotion } from 'react-native-reanimated';

const breathe = css.keyframes({
  '0%, 100%': { opacity: 0.35, transform: [{ scale: 0.86 }] },
  '50%': { opacity: 1, transform: [{ scale: 1 }] },
});

const DOT_DELAYS = [0, 180, 360];

export function TypingIndicator({ activity }: { activity: string | null }) {
  const styles = useStyles();
  const reducedMotion = useReducedMotion();
  return (
    <View style={styles.row} accessibilityRole="progressbar" accessibilityLabel={activity ?? 'Working'}>
      <View style={[styles.bubble, continuous]}>
        {DOT_DELAYS.map((delay) => (
          <Animated.View
            key={delay}
            style={[styles.dot, !reducedMotion && styles.breathing, { animationDelay: delay }]}
          />
        ))}
      </View>
      {activity ? (
        <AppText variant="footnote" color="secondary" style={styles.activity}>
          {activity}
        </AppText>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: Colors.chatBubbleAi,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.systemGray,
  },
  breathing: {
    animationName: breathe,
    animationDuration: 1200,
    animationIterationCount: 'infinite',
    animationTimingFunction: Motion.css.easeInOut,
  },
  activity: {
    flexShrink: 1,
  },
}));

export default TypingIndicator;
