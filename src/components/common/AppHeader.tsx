/**
 * AppHeader Component
 *
 * The navigation bar shared by the tabs, laid out like a conversation in Messages:
 * - Left: the chats button (Look back: every chat, search, what was kept), with a dot when a
 *   chat has news the user has not seen
 * - Center: the assistant's face and name; on Chat, the open chat's name under it. Tapping it
 *   opens Your Zoop.
 * - Right: a new chat, and the "⋯" menu
 *
 * Over the chat it is the bar material (nearly opaque white) with a hairline under it; over
 * the grouped screens it takes their gray and no line, as an iOS bar does at the top of a
 * list.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  BubbleChatAddIcon,
  MoreHorizontalIcon,
  SidebarLeftIcon,
} from '@hugeicons/core-free-icons';
import { makeStyles } from '@/context/ThemeContext';
import { Hairline, ScreenMargin } from '@/constants/theme';
import { useAgentProfile } from '@/context/AgentProfileContext';
import { AppText } from '@/components/ui/AppText';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { MascotAvatar } from './MascotAvatar';

export interface AppHeaderProps {
  /** Opens the chats panel at the left */
  onOpenSidebar: () => void;
  /** Opens the "⋯" menu */
  onOpenSettings: () => void;
  /** Starts a new chat */
  onNewChat: () => void;
  /** Opens Your Zoop */
  onMascotPress?: () => void;
  /** The screen under it: the chat, or a grouped screen. */
  background?: 'plain' | 'grouped';
  /** The open chat's name, shown under the assistant's on Chat. */
  chatTitle?: string | null;
  /** A chat has a message from Zoop the user has not seen. */
  hasNews?: boolean;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  onOpenSidebar,
  onOpenSettings,
  onNewChat,
  onMascotPress,
  background = 'plain',
  chatTitle,
  hasNews = false,
}) => {
  const styles = useStyles();
  const { profile, customAvatarUri } = useAgentProfile();
  // On a grouped screen, the round buttons are cells, as iOS draws them over a grouped list.
  const buttonSurface = background === 'grouped' ? styles.buttonOnGrouped : undefined;

  return (
    <View style={[styles.headerContainer, background === 'grouped' && styles.headerGrouped]}>
      <View style={styles.sideCol}>
        <View>
          <IconButton
            icon={SidebarLeftIcon}
            onPress={onOpenSidebar}
            accessibilityLabel={hasNews ? 'Chats, new messages' : 'Chats'}
            analyticsId="header_chats"
            size={38}
            style={buttonSurface}
            iconSize={21}
          />
          {hasNews ? <View style={styles.newsDot} pointerEvents="none" /> : null}
        </View>
      </View>

      <PressableScale
        onPress={onMascotPress || onOpenSettings}
        accessibilityRole="button"
        accessibilityLabel={`${profile.name}${chatTitle ? `, ${chatTitle}` : ''}. Your Zoop`}
        style={styles.centerCol}>
        <MascotAvatar size={34} icon={profile.icon} imageUri={customAvatarUri} color={profile.color} />
        <View style={styles.nameBlock}>
          <AppText variant="caption1" weight="700" numberOfLines={1}>
            {profile.name}
          </AppText>
          {chatTitle ? (
            <AppText variant="caption2" color="secondary" numberOfLines={1} style={styles.chatTitle}>
              {chatTitle}
            </AppText>
          ) : null}
        </View>
      </PressableScale>

      <View style={[styles.sideCol, styles.rightCol]}>
        <IconButton
          icon={BubbleChatAddIcon}
          onPress={onNewChat}
          accessibilityLabel="New chat"
          analyticsId="header_new_chat"
          size={38}
          style={buttonSurface}
          iconSize={20}
        />
        <IconButton
          icon={MoreHorizontalIcon}
          onPress={onOpenSettings}
          accessibilityLabel="More options"
          analyticsId="header_menu"
          size={38}
          style={buttonSurface}
          iconSize={22}
        />
      </View>
    </View>
  );
};

const useStyles = makeStyles((Colors) => StyleSheet.create({
  headerContainer: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ScreenMargin,
    paddingTop: 4,
    paddingBottom: 6,
    backgroundColor: Colors.barBackground,
    borderBottomWidth: Hairline,
    borderBottomColor: Colors.separator,
    zIndex: 10,
  },
  headerGrouped: {
    backgroundColor: Colors.groupedBackground,
    borderBottomColor: 'transparent',
  },
  buttonOnGrouped: {
    backgroundColor: Colors.secondaryGroupedBackground,
  },
  // Both sides as wide, so the face stays centred.
  sideCol: {
    width: 84,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 6,
  },
  rightCol: {
    justifyContent: 'flex-end',
  },
  // The name sits beside the face, so the bar stays one line tall and nothing reaches the
  // screen under it.
  centerCol: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minWidth: 0,
  },
  nameBlock: {
    alignItems: 'flex-start',
    flexShrink: 1,
    minWidth: 0,
    maxWidth: 130,
  },
  chatTitle: {
    marginTop: -1,
  },
  newsDot: {
    position: 'absolute',
    top: 1,
    right: 1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.systemRed,
    borderWidth: 2,
    borderColor: Colors.barBackground,
  },
}));

export default AppHeader;
