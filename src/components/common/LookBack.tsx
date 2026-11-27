/**
 * The chats panel, sliding in from the left of the tabs (the header's chats button, or a
 * swipe right on Chat). It answers "where was that?" and asks nothing of the eye (ADR-077):
 * one line per chat, by day, on a plain page.
 * 1. New chat and a search over everything ever said. A result opens that moment with what
 *    was said around it, and from there the chat itself.
 * 2. Memories and Files & links: what is kept, one tap away.
 * 3. The chats, newest first: the Zoop chat (where Zoop's own messages arrive) on top, the
 *    user's chats by day, then each routine's chat of results. A dot marks news.
 * 4. Settings, at the foot.
 */

import {
  Brain01Icon,
  BubbleChatAddIcon,
  Cancel01Icon,
  FileAttachmentIcon,
  Search01Icon,
  Settings01Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
import { IconButton } from '@/components/ui/IconButton';
import { continuous, Radius, ScreenMargin, Typography } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { getErrorMessage, isAbortError } from '@/lib/api/client';
import { searchMessages } from '@/lib/api/life';
import { listThreads } from '@/lib/api/threads';
import type { MessageHit, Thread } from '@/lib/api/types';
import { hasNews, useChatSeen } from '@/lib/chatSeen';
import { formatRelativeTime } from '@/lib/formatTime';
import { openChatThread, openMoment, openNewChat } from '@/lib/navigation';
import { queryKeys } from '@/lib/query';
import { track } from '@/lib/analytics';

const SEARCH_DELAY_MS = 280;
const MIN_QUERY = 2;
const RESULTS = 30;
const CHAT_LIST_LIMIT = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface LookBackProps {
  /** The panel refreshes its chats each time it opens. */
  visible: boolean;
  agentName: string;
  /** The chat open in the chat tab, drawn as selected. */
  activeThreadId: string | null;
  onClose: () => void;
}

type Section = { title: string; chats: Thread[] };

/** The user's chats by day, newest first; the Zoop chat and routines apart. */
export function chatSections(chats: Thread[], now: Date = new Date()): {
  main: Thread | null;
  sections: Section[];
  routines: Thread[];
} {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const today = startOfToday.getTime();
  const groups: Record<string, Thread[]> = { Today: [], Yesterday: [], 'This week': [], Earlier: [] };
  let main: Thread | null = null;
  const routines: Thread[] = [];
  for (const chat of chats) {
    if (chat.kind === 'main') {
      main = chat;
      continue;
    }
    if (chat.kind === 'routine') {
      routines.push(chat);
      continue;
    }
    const at = new Date(chat.updated_at).getTime();
    const key =
      at >= today ? 'Today' : at >= today - DAY_MS ? 'Yesterday' : at >= today - 6 * DAY_MS ? 'This week' : 'Earlier';
    groups[key].push(chat);
  }
  const sections = Object.entries(groups)
    .filter(([, list]) => list.length > 0)
    .map(([title, list]) => ({ title, chats: list }));
  return { main, sections, routines };
}

export function LookBack({ visible, agentName, activeThreadId, onClose }: LookBackProps) {
  const styles = useStyles();
  const Colors = usePalette();
  const [query, setQuery] = useState('');
  // What a search found, kept with the words it was for: it shows only while they are still
  // what the field says, so an answer to older words never stands in for a newer search.
  const [result, setResult] = useState<{
    query: string;
    hits: MessageHit[] | null;
    error: string | null;
  } | null>(null);
  const trimmed = query.trim();
  const isCurrent = result !== null && result.query === trimmed;
  const hits = isCurrent ? result.hits : null;
  const searchError = isCurrent ? result.error : null;
  const isSearching = trimmed.length >= MIN_QUERY && !isCurrent;

  const chats = useQuery({
    queryKey: queryKeys.chats,
    queryFn: ({ signal }) => listThreads({ limit: CHAT_LIST_LIMIT }, signal),
    staleTime: 20_000,
  });
  const seen = useChatSeen();
  const { refetch } = chats;
  const { main, sections, routines } = chatSections(chats.data?.items ?? []);

  useEffect(() => {
    if (visible) void refetch();
  }, [visible, refetch]);

  // Searching waits for a pause in typing, and an older search never overwrites a newer one.
  useEffect(() => {
    if (trimmed.length < MIN_QUERY) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchMessages(trimmed, RESULTS, controller.signal)
        .then((found) => {
          track('look_back_search', { length: trimmed.length, results: found.length });
          setResult({ query: trimmed, hits: found, error: null });
        })
        .catch((error) => {
          if (isAbortError(error, controller.signal)) return;
          setResult({
            query: trimmed,
            hits: null,
            error: getErrorMessage(error, 'Could not search right now'),
          });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  const go = (open: () => void) => {
    onClose();
    open();
  };
  const openChat = (thread: Thread) => {
    track('chat_opened', { kind: thread.kind, from: 'list' });
    go(() => openChatThread(thread.id));
  };

  const row = (thread: Thread) => (
    <ChatRow
      key={thread.id}
      title={thread.kind === 'main' ? agentName : thread.title}
      selected={thread.id === activeThreadId}
      news={hasNews(thread, seen) && thread.id !== activeThreadId}
      onPress={() => openChat(thread)}
    />
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left']}>
      <View style={styles.top}>
        <View style={styles.titleRow}>
          <AppText variant="title2">Chats</AppText>
          <IconButton
            icon={BubbleChatAddIcon}
            onPress={() => go(openNewChat)}
            accessibilityLabel="New chat"
            analyticsId="chats_new"
            size={38}
            iconSize={20}
          />
        </View>
        <View style={[styles.search, continuous]}>
          <HugeiconsIcon icon={Search01Icon} size={16} color={Colors.secondaryLabel} strokeWidth={2} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search"
            placeholderTextColor={Colors.placeholder}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search every chat"
          />
          {query ? (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Clear search">
              <HugeiconsIcon icon={Cancel01Icon} size={16} color={Colors.tertiaryLabel} strokeWidth={2.4} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {trimmed.length < MIN_QUERY ? (
        <View style={styles.shortcuts}>
          <Shortcut icon={Brain01Icon} title="Memories" onPress={() => go(() => router.push('/memories'))} />
          <Shortcut icon={FileAttachmentIcon} title="Files & links" onPress={() => go(() => router.push('/files'))} />
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}>
        {trimmed.length >= MIN_QUERY ? (
          <Results
            hits={hits}
            error={searchError}
            isSearching={isSearching}
            agentName={agentName}
            onOpen={(hit) => {
              track('look_back_opened', { role: hit.role, kind: hit.thread_kind });
              go(() => openMoment(hit.thread_id, hit.message_id));
            }}
          />
        ) : (
          <>
            {main ? row(main) : null}

            {sections.map((section) => (
              <View key={section.title}>
                <Heading>{section.title}</Heading>
                {section.chats.map(row)}
              </View>
            ))}

            {routines.length > 0 ? (
              <View>
                <Heading>Routines</Heading>
                {routines.map(row)}
              </View>
            ) : null}

            {chats.isError && !chats.data ? (
              <AppText variant="footnote" color="secondary" style={styles.note}>
                {getErrorMessage(chats.error, 'Could not load your chats')}
              </AppText>
            ) : null}
          </>
        )}
      </ScrollView>

      <Pressable
        onPress={() => go(() => router.push('/settings'))}
        accessibilityRole="button"
        accessibilityLabel="Settings"
        style={({ pressed }) => [styles.footer, pressed && styles.pressed]}>
        <HugeiconsIcon icon={Settings01Icon} size={20} color={Colors.secondaryLabel} strokeWidth={1.9} />
        <AppText variant="body">Settings</AppText>
      </Pressable>
    </SafeAreaView>
  );
}

function Shortcut({
  icon,
  title,
  onPress,
}: {
  icon: IconSvgElement;
  title: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.shortcut, continuous, pressed && styles.pressed]}>
      <HugeiconsIcon icon={icon} size={20} color={Colors.secondaryLabel} strokeWidth={1.9} />
      <AppText variant="body">{title}</AppText>
    </Pressable>
  );
}

function Heading({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <AppText variant="footnote" color="tertiary" style={styles.heading}>
      {children}
    </AppText>
  );
}

function ChatRow({
  title,
  selected,
  news,
  onPress,
}: {
  title: string;
  selected: boolean;
  news: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${title}${news ? ', new' : ''}`}
      style={({ pressed }) => [styles.row, continuous, selected && styles.rowSelected, pressed && styles.pressed]}>
      <AppText variant="body" weight={news ? '600' : '400'} numberOfLines={1} style={styles.rowTitle}>
        {title}
      </AppText>
      {news ? <View style={styles.newsDot} /> : null}
    </Pressable>
  );
}

function Results({
  hits,
  error,
  isSearching,
  agentName,
  onOpen,
}: {
  hits: MessageHit[] | null;
  error: string | null;
  isSearching: boolean;
  agentName: string;
  onOpen: (hit: MessageHit) => void;
}) {
  const styles = useStyles();
  if (error) {
    return (
      <AppText variant="subheadline" color="secondary" style={styles.note}>
        {error}
      </AppText>
    );
  }
  if (!hits) {
    return isSearching ? <ActivityIndicator style={styles.spinner} /> : null;
  }
  if (hits.length === 0) {
    return (
      <AppText variant="subheadline" color="secondary" style={styles.note}>
        Nothing said matches that. Try another word.
      </AppText>
    );
  }
  return (
    <>
      {hits.map((hit) => (
        <Pressable
          key={hit.message_id}
          onPress={() => onOpen(hit)}
          accessibilityRole="button"
          accessibilityHint="Shows this where it was said"
          style={({ pressed }) => [styles.hit, continuous, pressed && styles.pressed]}>
          <AppText variant="caption1" color="tertiary" numberOfLines={1}>
            {hit.role === 'user' ? 'You' : agentName} · {formatRelativeTime(hit.created_at)}
            {hit.thread_kind !== 'main' ? ` · ${hit.thread_title}` : ''}
          </AppText>
          <Snippet text={hit.snippet} />
        </Pressable>
      ))}
    </>
  );
}

/** The server marks matches with << and >>; they are drawn in bold, in the tint. */
function Snippet({ text }: { text: string }) {
  const Colors = usePalette();
  const parts = text.split(/(<<[^>]*>>)/g).filter(Boolean);
  return (
    <AppText variant="subheadline" numberOfLines={3}>
      {parts.map((part, index) =>
        part.startsWith('<<') && part.endsWith('>>') ? (
          <AppText key={index} variant="subheadline" weight="700" color={Colors.tint}>
            {part.slice(2, -2)}
          </AppText>
        ) : (
          part
        )
      )}
    </AppText>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: Colors.systemBackground,
    },
    top: {
      paddingHorizontal: ScreenMargin,
      paddingTop: 8,
      paddingBottom: 8,
      gap: 8,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    search: {
      height: 38,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      gap: 7,
    },
    searchInput: {
      ...Typography.body,
      flex: 1,
      color: Colors.label,
      paddingVertical: 0,
    },
    shortcuts: {
      paddingHorizontal: 8,
      paddingBottom: 6,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: Colors.separator,
    },
    shortcut: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 12,
      borderRadius: Radius.md,
    },
    scroll: {
      flex: 1,
    },
    content: {
      paddingHorizontal: 8,
      paddingBottom: 16,
    },
    heading: {
      marginTop: 16,
      marginBottom: 2,
      marginLeft: 12,
    },
    row: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      borderRadius: Radius.md,
    },
    rowSelected: {
      backgroundColor: Colors.fill,
    },
    rowTitle: {
      flex: 1,
    },
    newsDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: Colors.tint,
    },
    pressed: {
      backgroundColor: Colors.cellPressed,
    },
    hit: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 2,
      borderRadius: Radius.md,
    },
    footer: {
      minHeight: 50,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: ScreenMargin + 4,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    note: {
      marginTop: 14,
      marginHorizontal: 12,
    },
    spinner: {
      marginTop: 24,
    },
  })
);
