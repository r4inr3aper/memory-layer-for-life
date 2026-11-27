/**
 * A thought ('/thought/[id]'): what tapping one in Your mind opens. It used to open the stored
 * memory, which says what was saved and leaves you there. People's notes die because they
 * never get clearer and nothing comes of them, so this page is about what to do next: say it
 * better, find a step, write down why, or put it away.
 *
 * Every action that thinks opens a chat with the words ready to send. No model runs here.
 */

import { AlertCircleIcon } from '@hugeicons/core-free-icons';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Card, EmptyState, ListRow, ListSection, ScreenHeader } from '@/components/ui';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useRequireSession } from '@/hooks/useRequireSession';
import { track } from '@/lib/analytics';
import { ApiError, getErrorMessage } from '@/lib/api/client';
import { closeItem } from '@/lib/api/life';
import { createMemory, getMemory } from '@/lib/api/memories';
import { getThought } from '@/lib/api/mind';
import type { MindThought, MindThoughtDetail } from '@/lib/api/types';
import { formatRelativeTime } from '@/lib/formatTime';
import { haptic } from '@/lib/haptics';
import { canBecomeTask, canLetGo, kindLabel, thoughtActions } from '@/lib/mind';
import { openChatWithSkill, openMoment } from '@/lib/navigation';
import { queryClient, queryKeys } from '@/lib/query';

export default function ThoughtScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();
  const hasSession = useRequireSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({
    queryKey: queryKeys.thought(id ?? ''),
    queryFn: ({ signal }) => getThought(id ?? '', signal),
    enabled: hasSession && Boolean(id),
    // What else was said near it does not change from one look to the next.
    staleTime: 5 * 60_000,
  });
  const [added, setAdded] = useState(false);
  const detail = query.data;
  const missing = query.error instanceof ApiError && query.error.status === 404;
  const open = (thought: MindThought) =>
    router.push({ pathname: '/thought/[id]', params: { id: thought.id } });

  const setDone = (done: boolean) =>
    queryClient.setQueryData<MindThoughtDetail>(queryKeys.thought(id ?? ''), (current) =>
      current ? { ...current, thought: { ...current.thought, done } } : current
    );

  const putAway = async (done: boolean) => {
    if (!detail) return;
    haptic.light();
    track('thought_action', { kind: detail.thought.kind, action: done ? 'let_go' : 'bring_back' });
    setDone(done);
    try {
      await closeItem(detail.thought.id, done ? 'drop' : 'reopen');
    } catch (error) {
      setDone(!done);
      showToast(getErrorMessage(error, 'Could not change that'));
    }
  };

  const makeTask = async () => {
    if (!detail || added) return;
    haptic.light();
    track('thought_action', { kind: detail.thought.kind, action: 'to_do' });
    setAdded(true);
    try {
      await createMemory({ memory_type: 'task', content: detail.thought.title });
      showToast('On your list');
    } catch (error) {
      setAdded(false);
      showToast(getErrorMessage(error, 'Could not add that'));
    }
  };

  const whereISaidIt = async () => {
    if (!detail) return;
    track('thought_action', { kind: detail.thought.kind, action: 'source' });
    try {
      const memory = await getMemory(detail.thought.id);
      const threadId = memory.sources.find((source) => source.thread_id)?.thread_id;
      if (threadId) openMoment(threadId);
      else router.push({ pathname: '/memories/[id]', params: { id: detail.thought.id } });
    } catch (error) {
      showToast(getErrorMessage(error, 'Could not open that'));
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title={detail ? kindLabel(detail.thought.kind) : 'Thought'} fallbackHref="/(tabs)/mind" />
      {!detail ? (
        query.isError ? (
          <Card style={styles.margin}>
            <EmptyState
              compact
              icon={AlertCircleIcon}
              title={missing ? 'This thought is gone' : "Couldn't open this"}
              message={missing ? undefined : getErrorMessage(query.error, '')}
              actionTitle={missing ? undefined : 'Try again'}
              onAction={missing ? undefined : () => void query.refetch()}
            />
          </Card>
        ) : (
          <ActivityIndicator style={styles.spinner} color={Colors.systemGray} />
        )
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.words}>
            <AppText variant="title2" weight="600" selectable>
              {detail.text}
            </AppText>
            <AppText variant="footnote" color="secondary">
              {detail.thought.done
                ? `Put away · ${formatRelativeTime(detail.thought.created_at)}`
                : formatRelativeTime(detail.thought.created_at)}
            </AppText>
            {detail.themes.map((theme) => (
              <View key={theme.name} style={styles.theme}>
                <AppText variant="subheadline" weight="600">
                  {theme.name}
                </AppText>
                <AppText variant="footnote" color="secondary">
                  {theme.line}
                </AppText>
              </View>
            ))}
          </View>

          <ListSection header="Do something with it">
            {thoughtActions(detail.thought.kind, detail.text).map((action) => (
              <ListRow
                key={action.id}
                title={action.title}
                subtitle={action.subtitle}
                accessory="chevron"
                onPress={() => {
                  track('thought_action', { kind: detail.thought.kind, action: action.id });
                  openChatWithSkill('articulate', action.prompt);
                }}
              />
            ))}
            {canBecomeTask(detail.thought.kind) ? (
              <ListRow
                title={added ? 'On your list' : 'Make it a to-do'}
                accessory={added ? 'check' : 'none'}
                onPress={() => void makeTask()}
              />
            ) : null}
          </ListSection>

          {detail.shifts.length || detail.links.length ? (
            <ListSection header="Connected">
              {detail.shifts.map((shift) => (
                <ListRow
                  key={shift.thought.id}
                  title={shift.line}
                  numberOfLines={3}
                  subtitle={`${shift.moved_from ? 'Before' : 'After'}: ${shift.thought.title}`}
                  subtitleLines={2}
                  onPress={() => open(shift.thought)}
                />
              ))}
              {detail.links.map((link) => (
                <ListRow
                  key={link.thought.id}
                  title={link.why}
                  numberOfLines={3}
                  subtitle={link.thought.title}
                  subtitleLines={2}
                  onPress={() => open(link.thought)}
                />
              ))}
            </ListSection>
          ) : null}

          {detail.related.length ? (
            <ListSection header="Also on your mind">
              {detail.related.map((thought) => (
                <ListRow
                  key={thought.id}
                  title={thought.title}
                  numberOfLines={2}
                  subtitle={`${kindLabel(thought.kind)} · ${formatRelativeTime(thought.created_at)}`}
                  onPress={() => open(thought)}
                />
              ))}
            </ListSection>
          ) : null}

          <ListSection
            footer={
              canLetGo(detail.thought.kind) && !detail.thought.done
                ? 'Most ideas are fine to drop. Letting go keeps it in your memories and stops it coming back.'
                : undefined
            }>
            <ListRow title="Where I said it" accessory="chevron" onPress={() => void whereISaidIt()} />
            <ListRow
              title="Edit or delete"
              accessory="chevron"
              onPress={() => router.push({ pathname: '/memories/[id]', params: { id: detail.thought.id } })}
            />
            {canLetGo(detail.thought.kind) ? (
              <ListRow
                title={detail.thought.done ? 'Bring it back' : 'Let it go'}
                accessory="none"
                onPress={() => void putAway(!detail.thought.done)}
              />
            ) : null}
          </ListSection>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: Colors.groupedBackground,
    },
    content: {
      paddingBottom: 40,
    },
    margin: {
      marginHorizontal: ScreenMargin,
    },
    spinner: {
      marginTop: 48,
    },
    words: {
      paddingHorizontal: ScreenMargin + 4,
      paddingTop: 8,
      paddingBottom: 16,
      gap: 8,
    },
    theme: {
      marginTop: 4,
    },
  })
);
