/**
 * OfflineBanner: a small capsule under the header while the phone has no connection, so a
 * screen showing its saved copy says so (ADR-067). It goes as soon as the connection is back;
 * whatever waited (card decisions, usage events) is sent then.
 */

import { useNetInfo } from '@react-native-community/netinfo';
import { WifiDisconnected01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react-native';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { AppText } from '@/components/ui/AppText';
import { continuous, Motion } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';

const ENTER = FadeIn.duration(Motion.duration.small).easing(Motion.easeOut);
const EXIT = FadeOut.duration(Motion.duration.small).easing(Motion.easeOut);

export function OfflineBanner() {
  const styles = useStyles();
  const Colors = usePalette();
  const { isConnected, isInternetReachable } = useNetInfo();
  const offline = isConnected === false || isInternetReachable === false;
  if (!offline) return null;
  return (
    <View style={styles.wrap} pointerEvents="none">
      <Animated.View
        entering={ENTER}
        exiting={EXIT}
        style={[styles.pill, continuous]}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite">
        <HugeiconsIcon icon={WifiDisconnected01Icon} size={14} color={Colors.white} strokeWidth={2.2} />
        <AppText variant="footnote" weight="600" color={Colors.white}>
          Offline · showing what was saved
        </AppText>
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    wrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 4,
      alignItems: 'center',
      zIndex: 20,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
      backgroundColor: Colors.hud,
    },
  })
);
