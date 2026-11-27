/**
 * Conversation Screen ('/conversation'): a moment of the conversation, read-only.
 *
 * Opened from Look back. With `message_id`, a search result: that message with what was said
 * just before and after it, the found one marked. Without it, a thread kept apart from the
 * conversation, its latest messages: a side chat from before everything was one
 * conversation, or a rehearsal with its feedback. Nothing can be sent from here;
 * "Continue in chat" goes to the conversation, which is where anything new belongs.
 */

import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ReplyText } from '@/components/chat/ReplyText';
import { MascotAvatar } from '@/components/common/MascotAvatar';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { AppText, Button, EmptyState } from '@/components/ui';
import { continuous, ScreenMargin } from '@/constants/theme';
import { useAgentProfile } from '@/context/AgentProfileContext';
import { makeStyles } from '@/context/ThemeContext';
import { useRequireSession } from '@/hooks/useRequireSession';
import { getErrorMessage, isAbortError } from '@/lib/api/client';
import { getThread, listMessages, messagesAround } from '@/lib/api/threads';
import { buildRows } from '@/lib/messageRows';
import { openChatThread } from '@/lib/navigation';
import { visibleText } from '@/lib/skills';
import { type ChatMessage, toUiMessage } from '@/types';
import { AlertCircleIcon } from '@hugeicons/core-free-icons';

const AROUND = 6;
const ARCHIVE_LIMIT = 100;

export default function ConversationScreen() {
  const styles = useStyles();
  const hasSession = useRequireSession();
  const { thread_id: threadId, message_id: messageId } = useLocalSearchParams<{
    thread_id?: string;
    message_id?: string;
  }>();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [title, setTitle] = useState(messageId ? 'In context' : 'Earlier chat');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasSession || !threadId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const loaded = messageId
      ? messagesAround(threadId, messageId, { before: AROUND, after: AROUND }, signal)
      : listMessages(threadId, { limit: ARCHIVE_LIMIT }, signal).then((page) => page.items);
    loaded
      .then((items) => setMessages(items.map(toUiMessage)))
      .catch((loadError) => {
        if (!isAbortError(loadError, signal)) {
          setError(getErrorMessage(loadError, "Couldn't open this part of the conversation"));
        }
      });
    getThread(threadId, signal)
      .then((thread) => {
        if (thread.kind === 'side') setTitle(thread.title);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [hasSession, threadId, messageId]);

  const rows = useMemo(() => buildRows(messages ?? []), [messages]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader title={title} background="plain" fallbackHref="/(tabs)/chat" />
      {error ? (
        <EmptyState icon={AlertCircleIcon} title="Couldn't open it" message={error} />
      ) : !messages ? (
        <ActivityIndicator style={styles.spinner} />
      ) : (
        <>
          <Animated.ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}>
            {rows.map((row) => (
              <Line
                key={row.msg.id}
                msg={row.msg}
                day={row.day}
                showAuthor={row.showAuthor}
                spaced={row.gap === 'new'}
                found={row.msg.id === messageId}
              />
            ))}
          </Animated.ScrollView>
          <SafeAreaView edges={['bottom']} style={styles.footer}>
            <Button
              title="Continue in chat"
              variant="filled"
              size="large"
              block
              onPress={() => openChatThread(threadId)}
            />
          </SafeAreaView>
        </>
      )}
    </SafeAreaView>
  );
}

function Line({
  msg,
  day,
  showAuthor,
  spaced,
  found,
}: {
  msg: ChatMessage;
  day: string | null;
  showAuthor: boolean;
  spaced: boolean;
  found: boolean;
}) {
  const styles = useStyles();
  const { profile, customAvatarUri } = useAgentProfile();
  const isUser = msg.sender === 'user';
  const text = visibleText(msg) || (msg.attachments?.length ? `Sent ${msg.attachments.length} file(s)` : '');
  return (
    <View style={[styles.line, spaced && styles.lineSpaced, isUser && styles.lineUser]}>
      {day ? (
        <AppText variant="footnote" weight="700" align="center" style={styles.day}>
          {day} <AppText variant="footnote" color="tertiary">{msg.timestamp}</AppText>
        </AppText>
      ) : null}
      {showAuthor ? (
        <View style={styles.author}>
          <MascotAvatar size={22} icon={profile.icon} imageUri={customAvatarUri} color={profile.color} />
          <AppText variant="subheadline" weight="600">
            {profile.name}
          </AppText>
          <AppText variant="caption1" color="tertiary">
            {msg.timestamp}
          </AppText>
        </View>
      ) : null}
      <View style={[isUser && styles.userWrap, found && styles.found, found && continuous]}>
        {isUser ? (
          <View style={[styles.bubble, continuous]}>
            <AppText style={styles.bubbleText}>{text}</AppText>
          </View>
        ) : (
          <ReplyText text={msg.text} streaming={false} />
        )}
      </View>
      {found ? (
        <AppText variant="caption1" weight="600" color="tint" style={[styles.foundLabel, isUser && styles.foundLabelUser]}>
          What you searched for
        </AppText>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: Colors.systemBackground,
    },
    spinner: {
      marginTop: 48,
    },
    scroll: {
      flex: 1,
    },
    content: {
      paddingHorizontal: ScreenMargin,
      paddingTop: 12,
      paddingBottom: 24,
    },
    line: {
      marginTop: 4,
      alignItems: 'flex-start',
    },
    lineSpaced: {
      marginTop: 18,
    },
    lineUser: {
      alignItems: 'flex-end',
    },
    day: {
      alignSelf: 'center',
      marginBottom: 12,
    },
    author: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 4,
    },
    userWrap: {
      maxWidth: '82%',
    },
    bubble: {
      borderRadius: 20,
      paddingHorizontal: 14,
      paddingVertical: 9,
      backgroundColor: Colors.bubbleUser,
    },
    bubbleText: {
      color: Colors.bubbleUserText,
    },
    found: {
      borderRadius: 22,
      padding: 6,
      margin: -6,
      backgroundColor: Colors.tintFill,
    },
    foundLabel: {
      marginTop: 6,
    },
    foundLabelUser: {
      alignSelf: 'flex-end',
    },
    footer: {
      paddingHorizontal: ScreenMargin,
      paddingTop: 8,
      backgroundColor: Colors.systemBackground,
    },
  })
);
