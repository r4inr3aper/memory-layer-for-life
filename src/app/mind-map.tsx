/**
 * Your mind, the whole map ('/mind-map'): every theme and thought on one canvas that opens
 * fitted to the screen. Drag to move, pinch to zoom, double-tap to fit again; tap a glow to
 * name it. Laid out on a larger canvas than the screen, so nothing is crowded when zoomed in.
 */

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Cancel01Icon } from '@hugeicons/core-free-icons';
import { Constellation } from '@/components/mind/Constellation';
import { AppText, IconButton } from '@/components/ui';
import { Motion, ScreenMargin } from '@/constants/theme';
import { useTiles } from '@/context/ThemeContext';
import { getMind } from '@/lib/api/mind';
import { haptic } from '@/lib/haptics';
import { queryKeys } from '@/lib/query';

// The canvas is square and a little wider than the screen, so themes stay close together.
const CANVAS_SCALE = 1.25;
const MAX_ZOOM = 3;

export default function MindMapScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tiles = useTiles();
  // Measured, so the map is built for the space it really has.
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const query = useQuery({ queryKey: queryKeys.mind, queryFn: ({ signal }) => getMind(signal) });
  const map = query.data ?? null;
  const [selected, setSelected] = useState(-1);
  const theme = map && selected >= 0 ? map.themes[selected] : null;

  const canvasWidth = stage.width * CANVAS_SCALE;
  const canvasHeight = canvasWidth;
  // Starts with the whole canvas on screen.
  const fit = 1 / CANVAS_SCALE;

  const scale = useSharedValue(fit);
  const savedScale = useSharedValue(fit);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);

  const pan = usePanGesture({
    onActivate: () => {
      'worklet';
      savedX.set(x.get());
      savedY.set(y.get());
    },
    onUpdate: (event) => {
      'worklet';
      x.set(savedX.get() + event.translationX);
      y.set(savedY.get() + event.translationY);
    },
  });
  const pinch = usePinchGesture({
    onActivate: () => {
      'worklet';
      savedScale.set(scale.get());
    },
    onUpdate: (event) => {
      'worklet';
      scale.set(Math.min(MAX_ZOOM, Math.max(fit, savedScale.get() * event.scale)));
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onDeactivate: () => {
      'worklet';
      scale.set(withSpring(fit, Motion.spring.settle));
      x.set(withSpring(0, Motion.spring.settle));
      y.set(withSpring(0, Motion.spring.settle));
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch, doubleTap);

  const canvasStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  const ink = tiles.ink;
  return (
    <View style={[styles.root, { backgroundColor: ink.surface }]}>
      <GestureDetector gesture={gesture}>
        <View
          style={styles.stage}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setStage((current) =>
              current.width === width && current.height === height ? current : { width, height }
            );
          }}
          accessibilityLabel="Map of your thinking">
          <Animated.View
            style={[
              { width: canvasWidth, height: canvasHeight },
              canvasStyle,
            ]}>
            {map && stage.width > 0 ? (
              <Constellation
                map={map}
                width={canvasWidth}
                height={canvasHeight}
                selected={selected}
                onSelect={(index) => {
                  haptic.selection();
                  setSelected(index);
                }}
              />
            ) : null}
          </Animated.View>
        </View>
      </GestureDetector>

      <View style={[styles.close, { top: insets.top + 8 }]}>
        <IconButton
          icon={Cancel01Icon}
          onPress={() => router.back()}
          accessibilityLabel="Close the map"
        />
      </View>

      <View pointerEvents="none" style={[styles.caption, { bottom: insets.bottom + 20 }]}>
        {theme ? (
          <>
            <AppText display="title" color={ink.on}>
              {theme.name}
            </AppText>
            <AppText variant="subheadline" color={ink.on} numberOfLines={3}>
              {theme.line}
            </AppText>
          </>
        ) : (
          <AppText variant="footnote" color={ink.on} style={styles.hint}>
            Drag to move · Pinch to zoom · Double-tap to fit
          </AppText>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  close: {
    position: 'absolute',
    right: ScreenMargin,
  },
  caption: {
    position: 'absolute',
    left: ScreenMargin + 4,
    right: ScreenMargin + 4,
    gap: 4,
  },
  hint: {
    textAlign: 'center',
    opacity: 0.7,
  },
});
