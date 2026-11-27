/**
 * TabLayout Component ('/(tabs)/_layout.tsx')
 *
 * The five tabs, as pages you can swipe between (ADR-068):
 * 1. AppHeader: the face and name (and on Chat, the open chat's name), the chats panel at
 *    the left, a new chat and the "⋯" menu at the right
 * 2. The tabs on a native pager: swipe left from Chat to Today, then Mind, Tasks, and Gym;
 *    the page follows the finger and settles with the platform's own physics. Tapping the
 *    bar jumps straight to a tab, without sliding across the ones between.
 * 3. The bottom bar, a floating capsule: each tab a glyph and a label, the selected one on a
 *    capsule of its own in the tint. Pressing a tab shows the same capsule, never Android's
 *    ripple.
 * 4. The chats panel (Look back) slides in from the left: from the header's button, or by
 *    swiping right on Chat, where there is no tab further left. Swiping left goes to Today.
 * 5. A sideways gesture inside a tab (the day's ribbon, chip rows) keeps the
 *    finger: those places hold the pager still while touched (`usePagerLock`).
 * 6. Over everything: the "⋯" menu (built once, only revealed) and the name and avatar
 *    editor.
 *
 * Signed-in only: without a session it sends the user to the sign-in screen.
 */

import {
  Brain01Icon,
  CheckmarkSquare02Icon,
  Comment01Icon,
  Dumbbell01Icon,
  File01Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native';
import { Redirect, router, usePathname } from 'expo-router';
import { type MaterialTopTabBarProps, TopTabs } from 'expo-router/js-top-tabs';
import React, { startTransition, useCallback, useEffect, useState } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Drawer } from 'react-native-drawer-layout';
import type { LegacyPanGesture } from 'react-native-gesture-handler';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { AppHeader, LookBack, SettingsMenuModal } from '@/components/common';
import { OfflineBanner } from '@/components/common/OfflineBanner';
import { Elevation, Hairline } from '@/constants/theme';
import { useAgentProfile } from '@/context/AgentProfileContext';
import { useChatSession } from '@/context/ChatSessionContext';
import { PagerLockProvider, usePagerLocked } from '@/context/PagerLock';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useLocalNotificationSync } from '@/hooks/useLocalNotificationSync';
import { useRequireSession } from '@/hooks/useRequireSession';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { getMe } from '@/lib/api/me';
import { clearMessages, deleteThread, ensureMainThread, listThreads } from '@/lib/api/threads';
import { hasNews, loadChatSeen, useChatSeen } from '@/lib/chatSeen';
import { openChatThread, openNewChat } from '@/lib/navigation';
import { hasSeenWelcome } from '@/lib/onboarding';
import { supabase } from '@/lib/supabase';
import { queryKeys } from '@/lib/query';
import { confirmAsync } from '@/lib/dialogs';
import { buildTranscript, listAllMessages, shareTranscript } from '@/lib/transcript';

export const unstable_settings = { initialRouteName: 'chat' };

// Deleting messages never deletes the memories made from them (the user's choice).
const MEMORIES_KEPT = ' Memories Zoop saved from it are kept; manage them in Memories.';

// The bar is a capsule floating above whatever the system draws over the bottom edge.
const TAB_BAR_HEIGHT = 60;
const TAB_BAR_INSET = 4;
const TAB_BAR_MARGIN = 12;
const TAB_BAR_BOTTOM_GAP = 12;
// The header's height before it is measured; the "⋯" menu hangs from its real bottom edge.
const HEADER_HEIGHT = 66;
const MENU_GAP = 4;
// How many chats the panel lists, newest first.
const CHAT_LIST_LIMIT = 60;

// Look back covers most of the screen; the chat stays in view at its edge.
const LOOK_BACK_WIDTH = '85%';
// How far a swipe moves right on Chat before it opens Look back: past the platform's touch
// slop, so a mostly vertical move still scrolls the messages. A move to the left fails it
// at once, and the pager takes the finger to Today.
const SWIPE_OPEN_OFFSET = 12;

const TAB_BUILD_DELAY_MS = 400;

const TABS: { name: string; label: string; icon: IconSvgElement }[] = [
  { name: 'chat', label: 'Chat', icon: Comment01Icon },
  { name: 'feed', label: 'Today', icon: File01Icon },
  { name: 'mind', label: 'Mind', icon: Brain01Icon },
  { name: 'tasks', label: 'Tasks', icon: CheckmarkSquare02Icon },
  { name: 'gym', label: 'Gym', icon: Dumbbell01Icon },
];
const TAB_BY_NAME = Object.fromEntries(TABS.map((tab) => [tab.name, tab]));
const PAGES = TABS.map((tab) => tab.name);

/**
 * While Look back is closed, only a rightward swipe may start opening it, and a leftward one
 * gives up at once. The drawer hands over gesture-handler's classic `Gesture.Pan()` builder,
 * but its types, written for gesture-handler 2, name what version 3 calls the hooks API's
 * `PanGesture`; hence the cast.
 */
function openOnRightSwipe<Gesture>(gesture: Gesture): Gesture {
  (gesture as unknown as LegacyPanGesture)
    .activeOffsetX([-Number.MAX_SAFE_INTEGER, SWIPE_OPEN_OFFSET])
    .failOffsetX([-SWIPE_OPEN_OFFSET, Number.MAX_SAFE_INTEGER])
    .failOffsetY([-SWIPE_OPEN_OFFSET, SWIPE_OPEN_OFFSET]);
  return gesture;
}

/** One tab of the bar: its glyph on a pill when selected, its label under it. */
function BarTab({
  icon,
  label,
  focused,
  onPress,
  onLongPress,
}: {
  icon: IconSvgElement;
  label: string;
  focused: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const color = focused ? Colors.tint : Colors.tabInactive;
  const [hovered, setHovered] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onLongPress={onLongPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      // A click focuses the tab too, and only keyboard focus should show a ring.
      onFocus={(event) => setKeyboard(isKeyboardFocus(event.target))}
      onBlur={() => setKeyboard(false)}
      style={styles.tabButton}>
      {({ pressed }) => (
        <>
          <View
            style={[
              styles.tabPill,
              focused ? styles.tabSelected : pressed || hovered ? styles.tabPressed : null,
              keyboard && styles.tabFocusRing,
            ]}>
            <HugeiconsIcon icon={icon} size={21} color={color} strokeWidth={focused ? 2.2 : 1.9} />
          </View>
          <Text style={[styles.tabLabel, { color }, focused && styles.tabLabelSelected]} numberOfLines={1}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

function isKeyboardFocus(target: unknown): boolean {
  if (Platform.OS !== 'web') return false;
  return (target as { matches?: (selector: string) => boolean } | null)?.matches?.(':focus-visible') ?? false;
}

/** The bar under the pages: a capsule over the screen's own background. */
function BottomBar({ state, emitter, navigateToTab }: MaterialTopTabBarProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  // Clear of the phone's own bar, with room to breathe.
  const bottom = insets.bottom + TAB_BAR_BOTTOM_GAP;
  const onChat = state.routes[state.index]?.name === 'chat';
  return (
    <View style={[styles.tabBarArea, onChat && styles.tabBarAreaChat, { paddingBottom: bottom }]}>
      <View accessibilityRole="tablist" style={styles.tabBar}>
        {state.routes.map((route, index) => {
          const tab = TAB_BY_NAME[route.name];
          if (!tab) return null;
          const focused = state.index === index;
          return (
            <BarTab
              key={route.key}
              icon={tab.icon}
              label={tab.label}
              focused={focused}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) {
                  track('tab_tapped', { tab: route.name });
                  navigateToTab(route.key);
                }
              }}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
            />
          );
        })}
      </View>
    </View>
  );
}

/** The pager itself. It reads the lock, so it lives inside `PagerLockProvider`. */
function TabPages({ builtTabs, paused }: { builtTabs: number; paused: boolean }) {
  const locked = usePagerLocked();
  return (
    <TopTabs
      tabBarPosition="bottom"
      tabBar={(props) => <BottomBar {...props} />}
      keyboardDismissMode="on-drag"
      overScrollMode="never"
      screenListeners={({ route }) => ({
        swipeEnd: () => track('tab_swiped', { from: route.name }),
      })}
      screenOptions={{
        // A tap on the bar jumps; only the finger slides the pages.
        animationEnabled: false,
        swipeEnabled: !locked && !paused,
      }}>
      {PAGES.map((name, index) => (
        <TopTabs.Screen
          key={name}
          name={name}
          options={{
            title: TAB_BY_NAME[name]?.label ?? name,
            // Built one at a time after launch, so a first visit shows a finished screen.
            lazy: index >= builtTabs,
          }}
        />
      ))}
    </TopTabs>
  );
}

/** What the header says under the name on Chat: the chat's own name, once it has one. */
function chatTitleOf(
  thread: { kind: string; title?: string | null } | null,
  agentName: string
): string | null {
  if (!thread) return 'New chat';
  if (thread.kind === 'main') return null;
  const title = thread.title?.trim();
  if (!title || title === agentName) return thread.kind === 'side' ? 'New chat' : null;
  return title;
}

export default function TabLayout() {
  const styles = useStyles();
  const hasSession = useRequireSession();
  // The first time an account signs in here, the welcome pages come first.
  const [welcome, setWelcome] = useState<'unknown' | 'needed' | 'done'>('unknown');
  useEffect(() => {
    if (!hasSession) return;
    let isCurrent = true;
    void supabase.auth.getSession().then(async ({ data }) => {
      const userId = data.session?.user.id;
      const seen = userId ? await hasSeenWelcome(userId) : true;
      if (isCurrent) setWelcome(seen ? 'done' : 'needed');
    });
    return () => {
      isCurrent = false;
    };
  }, [hasSession]);
  const { profile } = useAgentProfile();
  const { activeThread, requestReload } = useChatSession();
  const insets = useSafeAreaInsets();
  // The header is shared by every tab, but its chat actions act on the chat tab's thread,
  // which stays loaded while other tabs are shown. Offer them only while Chat is open.
  const pathname = usePathname();
  const isChatOpen = pathname === '/chat';
  const openChat = isChatOpen ? activeThread : null;
  // A swipe on Chat can start anywhere across the screen, not only at its edge (where
  // Android's own back gesture lives).
  const { width: windowWidth } = useWindowDimensions();

  // Tabs are built one at a time once the app has settled, so the first visit to a tab shows
  // a finished screen instead of building it under the finger.
  const [builtTabs, setBuiltTabs] = useState(1);
  useEffect(() => {
    if (!hasSession || builtTabs >= PAGES.length) return;
    const timer = setTimeout(
      () => startTransition(() => setBuiltTabs((count) => count + 1)),
      TAB_BUILD_DELAY_MS
    );
    return () => clearTimeout(timer);
  }, [hasSession, builtTabs]);

  const [isLookBackOpen, setIsLookBackOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(HEADER_HEIGHT);

  // The chat list, shared with the panel: kept on the device, refreshed when the app returns.
  useEffect(() => {
    void loadChatSeen();
  }, []);
  const chats = useQuery({
    queryKey: queryKeys.chats,
    queryFn: ({ signal }) => listThreads({ limit: CHAT_LIST_LIMIT }, signal),
    enabled: hasSession,
    staleTime: 20_000,
  });
  useLocalNotificationSync(hasSession);
  const me = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => getMe(signal),
    enabled: hasSession,
  });
  const seen = useChatSeen();
  const anyNews = (chats.data?.items ?? []).some(
    (thread) => thread.id !== openChat?.id && hasNews(thread, seen)
  );

  // Android's back button closes Look back before it leaves the screen.
  useEffect(() => {
    if (!isLookBackOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setIsLookBackOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [isLookBackOpen]);

  const closeMenu = useCallback(() => setIsMenuOpen(false), []);

  const handleClearChat = async () => {
    const thread = openChat;
    if (!thread) {
      showToast('Open a chat first.');
      return;
    }
    const confirmed = await confirmAsync({
      title: 'Clear this chat?',
      message: "Every message in this chat will be deleted. This can't be undone." + MEMORIES_KEPT,
      confirmText: 'Clear',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await clearMessages(thread.id);
      requestReload();
      showToast('Chat cleared');
    } catch (error) {
      console.error('Failed to clear chat:', error);
      showToast(getErrorMessage(error, 'Could not clear the chat'));
    }
  };

  const handleDeleteChat = async () => {
    const thread = openChat;
    if (!thread || thread.kind === 'main') return;
    const confirmed = await confirmAsync({
      title: 'Delete this chat?',
      message: "The chat and its messages will be deleted. This can't be undone." + MEMORIES_KEPT,
      confirmText: 'Delete',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await deleteThread(thread.id);
      const main = await ensureMainThread();
      openChatThread(main.id);
      void chats.refetch();
      showToast('Chat deleted');
    } catch (error) {
      console.error('Failed to delete chat:', error);
      showToast(getErrorMessage(error, 'Could not delete the chat'));
    }
  };

  const handleShareChat = async () => {
    const thread = openChat;
    if (!thread) {
      showToast('Open a chat first.');
      return;
    }
    try {
      const transcript = buildTranscript(await listAllMessages(thread.id), profile.name);
      if (!transcript) {
        showToast("There's nothing to share yet.");
        return;
      }
      const outcome = await shareTranscript(transcript, `Chat with ${profile.name}`);
      if (outcome === 'copied') {
        showToast('Transcript copied to the clipboard');
      }
    } catch (error) {
      console.error('Failed to share chat:', error);
      showToast(getErrorMessage(error, 'Could not share the chat'));
    }
  };

  if (welcome === 'needed') {
    return <Redirect href="/welcome" />;
  }
  if (!hasSession || welcome === 'unknown') {
    // Nothing that calls the API renders before the session is confirmed.
    return <View style={styles.safeArea} />;
  }

  return (
    <PagerLockProvider>
      <Drawer
        open={isLookBackOpen}
        onOpen={() => setIsLookBackOpen(true)}
        onClose={() => setIsLookBackOpen(false)}
        drawerType="slide"
        drawerStyle={styles.lookBack}
        overlayStyle={styles.lookBackOverlay}
        // Swiping opens it on Chat only; once open, a swipe left closes it from any tab.
        swipeEnabled={isChatOpen || isLookBackOpen}
        swipeEdgeWidth={windowWidth}
        configureGestureHandler={isLookBackOpen ? undefined : openOnRightSwipe}
        renderDrawerContent={() => (
          <LookBack
            visible={isLookBackOpen}
            agentName={profile.name}
            activeThreadId={activeThread?.id ?? null}
            onClose={() => setIsLookBackOpen(false)}
          />
        )}>
        <SafeAreaView
          style={[styles.safeArea, !isChatOpen && styles.safeAreaGrouped]}
          edges={['top', 'left', 'right']}>
          <View onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
          <AppHeader
            background={isChatOpen ? 'plain' : 'grouped'}
            chatTitle={isChatOpen ? chatTitleOf(activeThread, profile.name) : null}
            hasNews={anyNews}
            onOpenSidebar={() => setIsLookBackOpen(true)}
            onOpenSettings={() => setIsMenuOpen(true)}
            onNewChat={openNewChat}
            onMascotPress={() => router.push('/your-zoop')}
          />
          </View>

          <View style={styles.contentContainer}>
            <OfflineBanner />
            <TabPages builtTabs={builtTabs} paused={isLookBackOpen} />
          </View>

          <SettingsMenuModal
            visible={isMenuOpen}
            top={insets.top + headerHeight + MENU_GAP}
            showChatActions={openChat !== null}
            canDeleteChat={openChat !== null && openChat.kind !== 'main'}
            onClose={closeMenu}
            onNewChat={openNewChat}
            onOpenSettings={() => router.push('/settings')}
            onOpenMemories={() => router.push('/memories')}
            onOpenStory={() => router.push('/story')}
            onOpenYourZoop={() => router.push('/your-zoop')}
            onOpenOwner={me.data?.is_owner ? () => router.push('/owner') : undefined}
            onClearChat={handleClearChat}
            onShareChat={handleShareChat}
            onDeleteChat={handleDeleteChat}
          />
        </SafeAreaView>
      </Drawer>
    </PagerLockProvider>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: Colors.systemBackground,
    },
    // The tabs other than Chat are grouped screens; the status bar area matches them.
    safeAreaGrouped: {
      backgroundColor: Colors.groupedBackground,
    },
    contentContainer: {
      flex: 1,
      backgroundColor: Colors.systemBackground,
    },
    // Behind the floating bar: the tab's own ground, so it reads as one surface.
    tabBarArea: {
      backgroundColor: Colors.groupedBackground,
      paddingTop: 6,
      paddingHorizontal: TAB_BAR_MARGIN,
    },
    tabBarAreaChat: {
      backgroundColor: Colors.systemBackground,
    },
    tabBar: {
      height: TAB_BAR_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      padding: TAB_BAR_INSET,
      borderRadius: TAB_BAR_HEIGHT / 2,
      backgroundColor: Colors.elevatedBackground,
      borderWidth: Hairline,
      borderColor: Colors.separator,
      ...Elevation.raised,
    },
    // The whole column is the touch target; every state is drawn on the pill behind the
    // glyph. The browser's own ring would box the column, so the pill draws focus instead.
    tabButton: {
      flex: 1,
      height: TAB_BAR_HEIGHT - TAB_BAR_INSET * 2,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
    },
    tabPill: {
      width: 54,
      height: 30,
      borderRadius: 15,
      borderWidth: 2,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabFocusRing: {
      borderColor: Colors.tint,
    },
    tabSelected: {
      backgroundColor: Colors.tabActiveBg,
    },
    tabPressed: {
      backgroundColor: Colors.quaternaryFill,
    },
    tabLabel: {
      fontSize: 10.5,
      lineHeight: 13,
      fontWeight: '500',
      letterSpacing: 0.1,
    },
    tabLabelSelected: {
      fontWeight: '700',
    },
    lookBack: {
      width: LOOK_BACK_WIDTH,
      backgroundColor: Colors.systemBackground,
    },
    lookBackOverlay: {
      backgroundColor: Colors.scrim,
    },
  })
);
