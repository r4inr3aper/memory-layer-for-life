/**
 * MessageActionMenu: what a long press on a chat message opens, as iOS shows a message's
 * context menu. The screen dims, a preview of the message rises where it was, and a menu
 * of actions sits under it: Copy and Share.
 *
 * Copying fires a success tick and a toast; a tap anywhere else closes it. Actions start
 * after the modal has closed, because iOS cannot present a share sheet over one.
 */

import { AppText } from '@/components/ui/AppText';
import { Colors } from '@/constants/colors';
import { Elevation, Hairline, Motion, Radius, ScreenMargin, continuous } from '@/constants/theme';
import { showToast } from '@/context/ToastContext';
import { copyText } from '@/lib/clipboard';
import { haptic } from '@/lib/haptics';
import { Copy01Icon, Share01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native';
import React from 'react';
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import Animated, { Keyframe } from 'react-native-reanimated';

const AFTER_CLOSE_DELAY_MS = Platform.OS === 'ios' ? 350 : 0;

// Built once: the preview and menu grow into place, never from nothing.
const ENTER = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.95 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: Motion.easeOut },
}).duration(200);

export interface MessageActionMenuProps {
  visible: boolean;
  /** The message's text as written (Markdown for replies); null while closed. */
  text: string | null;
  /** Whether the user wrote it, which decides the preview's colours and side. */
  isUser: boolean;
  onClose: () => void;
}

export function MessageActionMenu({ visible, text, isUser, onClose }: MessageActionMenuProps) {
  const closeThen = (action: () => void) => () => {
    onClose();
    setTimeout(action, AFTER_CLOSE_DELAY_MS);
  };

  const copy = async () => {
    if (!text) return;
    if (await copyText(text)) {
      haptic.success();
      showToast('Copied');
    } else {
      haptic.error();
      showToast('Copying needs the latest version of the app.', 3000);
    }
  };

  const share = async () => {
    if (!text) return;
    try {
      await Share.share({ message: text });
    } catch (error) {
      console.warn('[chat] Could not share the message:', error);
      showToast('Could not share this message');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close the menu">
        <View style={[styles.column, isUser ? styles.columnEnd : styles.columnStart]}>
          <Animated.View
            entering={ENTER}
            style={[
              styles.preview,
              continuous,
              isUser ? styles.previewUser : styles.previewAgent,
              isUser ? styles.originEnd : styles.originStart,
            ]}>
            <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
              <Pressable>
                <AppText color={isUser ? Colors.chatBubbleUserText : Colors.label}>{text}</AppText>
              </Pressable>
            </ScrollView>
          </Animated.View>

          <Animated.View
            entering={ENTER}
            style={[styles.menu, continuous, isUser ? styles.originEnd : styles.originStart]}>
            <MenuItem label="Copy" icon={Copy01Icon} onPress={closeThen(() => void copy())} />
            <View style={styles.separator} />
            <MenuItem label="Share" icon={Share01Icon} onPress={closeThen(() => void share())} />
          </Animated.View>
        </View>
      </Pressable>
    </Modal>
  );
}

function MenuItem({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: IconSvgElement;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
      <AppText variant="body">{label}</AppText>
      <HugeiconsIcon icon={icon} size={19} color={Colors.label} strokeWidth={1.9} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: Colors.scrim,
    paddingHorizontal: ScreenMargin,
  },
  column: {
    gap: 10,
  },
  columnStart: { alignItems: 'flex-start' },
  columnEnd: { alignItems: 'flex-end' },
  originStart: { transformOrigin: 'top left' },
  originEnd: { transformOrigin: 'top right' },
  preview: {
    maxWidth: '88%',
    maxHeight: 280,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
  },
  previewUser: { backgroundColor: Colors.chatBubbleUser },
  previewAgent: { backgroundColor: Colors.chatBubbleAi },
  menu: {
    width: 250,
    borderRadius: Radius.md + 2,
    backgroundColor: Colors.white,
    overflow: 'hidden',
    ...Elevation.floating,
  },
  item: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
    backgroundColor: Colors.white,
  },
  itemPressed: {
    backgroundColor: Colors.cellPressed,
  },
  separator: {
    height: Hairline,
    backgroundColor: Colors.separator,
  },
});

export default MessageActionMenu;
