/**
 * A notification that arrives while the app is open, drawn by the app: Zoop's face, what it
 * is about, and the same actions the lock screen offers. It drops in from the top and leaves
 * by itself.
 */

import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MascotAvatar } from '@/components/common/MascotAvatar';
import { AppText, Button, PressableScale } from '@/components/ui';
import { Elevation, Motion, Radius, ScreenMargin, continuous } from '@/constants/theme';
import { makeStyles } from '@/context/ThemeContext';
import { haptic } from '@/lib/haptics';
import {
  completeFromNotification,
  openFromNotification,
  snoozeFromNotification,
} from '@/lib/localNotifications';
import { loadNotifications } from '@/lib/pushNotifications';

const SHOWN_MS = 8000;
const ENTER = FadeInUp.duration(Motion.duration.toastIn).easing(Motion.easeOut);
const LEAVE = FadeOutUp.duration(Motion.duration.toastOut).easing(Motion.easeOut);

interface Shown {
  id: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
}

const KIND_LABEL: Record<string, string> = {
  reminder: 'Reminder',
  routine: 'Routine',
  test: 'Test',
};

export function NotificationBanner() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState<Shown | null>(null);

  useEffect(() => {
    let subscription: { remove: () => void } | null = null;
    let cancelled = false;
    void loadNotifications().then((Notifications) => {
      if (!Notifications || cancelled) return;
      subscription = Notifications.addNotificationReceivedListener((notification) => {
        const { title, body, data } = notification.request.content;
        if (typeof data?.kind !== 'string') return;
        haptic.medium();
        setShown({
          id: notification.request.identifier,
          title: title ?? 'Zoop',
          body: body ?? '',
          data,
        });
      });
    });
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, []);

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  if (!shown) return null;
  const memoryId = typeof shown.data.memory_id === 'string' ? shown.data.memory_id : null;
  const close = () => setShown(null);

  return (
    <Animated.View
      key={shown.id}
      entering={ENTER}
      exiting={LEAVE}
      pointerEvents="box-none"
      style={[styles.layer, { top: insets.top + 6 }]}>
      <PressableScale
        pressedScale={0.98}
        onPress={() => {
          close();
          openFromNotification(shown.data);
        }}
        accessibilityRole="alert"
        accessibilityLabel={`${shown.title}. ${shown.body}`}
        style={[styles.card, continuous]}>
        <View style={styles.top}>
          <MascotAvatar size={40} />
          <View style={styles.text}>
            <AppText variant="caption2" weight="700" color="secondary">
              {KIND_LABEL[String(shown.data.kind)] ?? 'Zoop'}
            </AppText>
            <AppText variant="headline" numberOfLines={2}>
              {shown.title}
            </AppText>
            <AppText variant="footnote" color="secondary" numberOfLines={2}>
              {shown.body}
            </AppText>
          </View>
        </View>
        {memoryId ? (
          <View style={styles.actions}>
            <Button
              title="In 1 hour"
              variant="gray"
              size="small"
              analyticsId="notification.snooze"
              style={styles.action}
              onPress={() => {
                close();
                void snoozeFromNotification(memoryId);
              }}
            />
            <Button
              title="Done"
              variant="filled"
              size="small"
              analyticsId="notification.done"
              style={styles.action}
              onPress={() => {
                close();
                void completeFromNotification(memoryId);
              }}
            />
          </View>
        ) : null}
      </PressableScale>
    </Animated.View>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    layer: {
      position: 'absolute',
      left: ScreenMargin - 4,
      right: ScreenMargin - 4,
      zIndex: 100,
    },
    card: {
      padding: 12,
      gap: 10,
      borderRadius: Radius.sheet,
      backgroundColor: Colors.elevatedBackground,
      ...Elevation.floating,
    },
    top: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    text: {
      flex: 1,
      minWidth: 0,
    },
    actions: {
      flexDirection: 'row',
      gap: 8,
    },
    action: {
      flex: 1,
    },
  })
);
