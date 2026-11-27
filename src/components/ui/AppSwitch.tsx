/**
 * AppSwitch: the iOS switch, drawn the same on every platform (51 x 31 track, 27 pt white
 * thumb, iOS green), with a selection tick when it flips.
 *
 * Two layers make the colour change without animating a colour: a gray track, and a green
 * one on top that fades in. The thumb slides on a transform. Reduce Motion flips it at once.
 */

import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View, type SwitchProps } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { makeStyles } from '@/context/ThemeContext';
import { Elevation, Motion } from '@/constants/theme';
import { haptic } from '@/lib/haptics';

const TRACK_WIDTH = 51;
const TRACK_HEIGHT = 31;
const THUMB = 27;
const INSET = 2;
const TRAVEL = TRACK_WIDTH - THUMB - INSET * 2;
const DURATION = 220;

type AppSwitchProps = Pick<
  SwitchProps,
  'value' | 'onValueChange' | 'disabled' | 'testID' | 'accessibilityLabel' | 'accessibilityHint'
>;

export function AppSwitch({
  value = false,
  onValueChange,
  disabled,
  testID,
  accessibilityLabel,
  accessibilityHint,
}: AppSwitchProps) {
  const styles = useStyles();
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(value ? 1 : 0);

  useEffect(() => {
    const target = value ? 1 : 0;
    progress.set(
      reducedMotion ? target : withTiming(target, { duration: DURATION, easing: Motion.easeOut })
    );
  }, [value, reducedMotion, progress]);

  const onStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.get() * TRAVEL }],
  }));

  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: value, disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      onPress={() => {
        haptic.selection();
        onValueChange?.(!value);
      }}
      style={disabled ? styles.disabled : undefined}>
      <View style={styles.track}>
        <Animated.View style={[styles.on, onStyle]} />
        <Animated.View style={[styles.thumb, thumbStyle]} />
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  track: {
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    backgroundColor: Colors.systemGray5,
    justifyContent: 'center',
    paddingHorizontal: INSET,
  },
  on: {
    ...StyleSheet.absoluteFill,
    borderRadius: TRACK_HEIGHT / 2,
    backgroundColor: Colors.systemGreen,
  },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: Colors.white,
    ...Elevation.raised,
  },
  disabled: {
    opacity: 0.4,
  },
}));

export default AppSwitch;
