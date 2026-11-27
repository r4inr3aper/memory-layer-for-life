/**
 * Pause Screen ('/pause')
 *
 * A short quiet moment, from a Move. A slow circle breathes, the time counts down, and nothing
 * else asks for anything. With Reduce Motion the circle stays still.
 */

import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import { Night, Tile } from '@/constants/colors';
import { continuous, ScreenMargin } from '@/constants/theme';
import { haptic } from '@/lib/haptics';

const BREATH_MS = 5000;
const CIRCLE = 220;
const REST_SCALE = 0.72;
const DEFAULT_SECONDS = 60;
const TICK_MS = 1000;

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function PauseScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const params = useLocalSearchParams<{ seconds?: string; title?: string; detail?: string }>();
  const total = Number(params.seconds) || DEFAULT_SECONDS;
  const [left, setLeft] = useState(total);
  const breath = useSharedValue(REST_SCALE);

  useEffect(() => {
    if (!reduced) {
      breath.set(
        withRepeat(
          withTiming(1, { duration: BREATH_MS, easing: Easing.inOut(Easing.sin) }),
          -1,
          true
        )
      );
    }
    return () => cancelAnimation(breath);
  }, [breath, reduced]);

  useEffect(() => {
    if (left <= 0) {
      haptic.light();
      return;
    }
    const timer = setTimeout(() => setLeft((value) => value - 1), TICK_MS);
    return () => clearTimeout(timer);
  }, [left]);

  const circle = useAnimatedStyle(() => ({ transform: [{ scale: breath.get() }] }));
  const finished = left <= 0;

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 16) + 8 },
      ]}>
      <View style={styles.texts}>
        <AppText display="card" color={Night.label} align="center">
          {params.title}
        </AppText>
        <AppText variant="subheadline" color={Night.secondaryLabel} align="center">
          {params.detail}
        </AppText>
      </View>
      <View style={styles.middle}>
        <Animated.View style={[styles.circle, circle]} />
        <AppText
          display="number"
          color={Tile.ink.surface}
          style={styles.time}
          accessibilityLiveRegion="polite">
          {finished ? 'There.' : clock(left)}
        </AppText>
      </View>
      <PressableScale
        onPress={() => router.back()}
        accessibilityRole="button"
        style={[styles.button, continuous]}>
        <AppText variant="headline" color={Tile.ink.surface}>
          {finished ? 'Back to it' : 'End early'}
        </AppText>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Night.background,
    paddingHorizontal: ScreenMargin,
    justifyContent: 'space-between',
  },
  texts: {
    gap: 8,
    paddingHorizontal: 8,
  },
  middle: {
    alignItems: 'center',
    justifyContent: 'center',
    height: CIRCLE,
  },
  circle: {
    position: 'absolute',
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    backgroundColor: Tile.mint.surface,
  },
  time: {
    position: 'absolute',
  },
  button: {
    minHeight: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Tile.paper.surface,
  },
});
