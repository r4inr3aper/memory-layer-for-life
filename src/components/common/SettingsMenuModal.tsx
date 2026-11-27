/**
 * The header's "⋯" menu: an iOS pull-down menu anchored to the button. It is built once and
 * only revealed, over the tabs rather than in a native modal window, so a tap opens it in
 * the same frame. It grows out of the button (from 95% at its top-right corner, with a fade)
 * and lists, in groups:
 * 1. New chat
 * 2. On Chat: Share this chat, Clear it, Delete it (not the Zoop chat)
 * 3. Your story, Memories, and the owner's console for the owner
 * 4. Settings
 */

import {
  Brain01Icon,
  BubbleChatAddIcon,
  Crown02Icon,
  Delete02Icon,
  RefreshIcon,
  Edit02Icon,
  Settings01Icon,
  SparklesIcon,
  Share01Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native';
import React, { useEffect } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { AppText } from '@/components/ui/AppText';
import { Elevation, Hairline, Motion, Radius, continuous } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { haptic } from '@/lib/haptics';

// iOS cannot present an alert or a share sheet while a touch is still settling; the action
// starts on the next frame instead.
const AFTER_CLOSE_DELAY_MS = Platform.OS === 'ios' ? 60 : 0;
const ENTER_MS = 180;
const LEAVE_MS = 120;

export interface SettingsMenuModalProps {
  visible: boolean;
  /** Whether the chat is on screen, so the chat actions have a chat to act on */
  showChatActions?: boolean;
  /** Whether the open chat can be deleted (any but the Zoop chat) */
  canDeleteChat?: boolean;
  /** Distance from the top of its container to just under the header's buttons */
  top: number;
  onClose: () => void;
  onNewChat: () => void;
  onOpenSettings: () => void;
  onOpenMemories: () => void;
  onOpenStory: () => void;
  onOpenYourZoop: () => void;
  /** Set only for the owner of the app. */
  onOpenOwner?: () => void;
  onClearChat: () => void;
  onShareChat?: () => void;
  onDeleteChat?: () => void;
}

export const SettingsMenuModal: React.FC<SettingsMenuModalProps> = ({
  visible,
  showChatActions = false,
  canDeleteChat = false,
  top,
  onClose,
  onNewChat,
  onOpenSettings,
  onOpenMemories,
  onOpenStory,
  onOpenYourZoop,
  onOpenOwner,
  onClearChat,
  onShareChat,
  onDeleteChat,
}) => {
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  const shown = useSharedValue(0);

  useEffect(() => {
    shown.set(
      withTiming(visible ? 1 : 0, {
        duration: visible ? ENTER_MS : LEAVE_MS,
        easing: Motion.easeOut,
      })
    );
  }, [visible, shown]);

  // Android's back button closes the menu first.
  useEffect(() => {
    if (!visible) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [visible, onClose]);

  const menuStyle = useAnimatedStyle(() => {
    const progress = shown.get();
    return {
      opacity: progress,
      transform: reduceMotion ? [] : [{ scale: 0.95 + 0.05 * progress }],
    };
  });

  const closeThen = (action?: () => void) => () => {
    haptic.light();
    onClose();
    if (action) setTimeout(action, AFTER_CLOSE_DELAY_MS);
  };

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents={visible ? 'auto' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessible={visible}
        accessibilityLabel="Close the menu"
      />
      <Animated.View style={[styles.menu, continuous, { top }, menuStyle]}>
        <MenuItem label="New chat" icon={BubbleChatAddIcon} onPress={closeThen(onNewChat)} />

        {showChatActions ? (
          <>
            <View style={styles.groupGap} />
            <MenuItem label="Share this chat" icon={Share01Icon} onPress={closeThen(onShareChat)} />
            <MenuSeparator />
            <MenuItem label="Clear messages" icon={RefreshIcon} onPress={closeThen(onClearChat)} />
            {canDeleteChat ? (
              <>
                <MenuSeparator />
                <MenuItem
                  label="Delete this chat"
                  icon={Delete02Icon}
                  destructive
                  onPress={closeThen(onDeleteChat)}
                />
              </>
            ) : null}
          </>
        ) : null}

        <View style={styles.groupGap} />
        <MenuItem label="Your Zoop" icon={Edit02Icon} onPress={closeThen(onOpenYourZoop)} />
        <MenuItem label="Your story" icon={SparklesIcon} onPress={closeThen(onOpenStory)} />
        <MenuSeparator />
        <MenuItem label="Memories" icon={Brain01Icon} onPress={closeThen(onOpenMemories)} />

        <View style={styles.groupGap} />
        {onOpenOwner ? (
          <>
            <MenuItem label="Owner console" icon={Crown02Icon} onPress={closeThen(onOpenOwner)} />
            <MenuSeparator />
          </>
        ) : null}
        <MenuItem label="Settings" icon={Settings01Icon} onPress={closeThen(onOpenSettings)} />
      </Animated.View>
    </View>
  );
};

/** A menu item as iOS draws one: the label at the left, its glyph at the right. */
function MenuItem({
  label,
  icon,
  destructive = false,
  onPress,
}: {
  label: string;
  icon: IconSvgElement;
  destructive?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const color = destructive ? Colors.systemRed : Colors.label;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
      <AppText variant="body" style={{ color }} numberOfLines={1}>
        {label}
      </AppText>
      <HugeiconsIcon icon={icon} size={19} color={color} strokeWidth={1.9} />
    </Pressable>
  );
}

function MenuSeparator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  menu: {
    position: 'absolute',
    right: 12,
    width: 250,
    borderRadius: Radius.md + 2,
    backgroundColor: Colors.elevatedBackground,
    overflow: 'hidden',
    transformOrigin: 'top right',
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
    backgroundColor: Colors.elevatedBackground,
  },
  itemPressed: {
    backgroundColor: Colors.cellPressed,
  },
  separator: {
    height: Hairline,
    backgroundColor: Colors.separator,
  },
  // iOS separates groups of a menu with a thick gray band.
  groupGap: {
    height: 8,
    backgroundColor: Colors.systemGray6,
  },
}));

export default SettingsMenuModal;
