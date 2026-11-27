/**
 * Today Tab Screen ('/(tabs)/feed').
 *
 * What needs you, then what has been on your mind: at most five tiles, the most pressing the
 * biggest. The screen changes with the hour (Plan, Now, Close). What appears is decided in
 * `src/lib/todayBoard.ts`, from the API alone. Only the day's own cards are needed for the
 * screen to work; every other source fails on its own.
 */

import { useFocusEffect, useRouter } from 'expo-router';
import { AlertCircleIcon } from '@hugeicons/core-free-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { DayRibbon } from '@/components/today/DayRibbon';
import { MoodPicker } from '@/components/today/MoodPicker';
import { BentoGrid } from '@/components/today/BentoGrid';
import { TodayTile, type TodayActions } from '@/components/today/TodayTile';
import { AppText, Card, EmptyState } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { ScreenMargin } from '@/constants/theme';
import { showToast } from '@/context/ToastContext';
import { useScreenReady } from '@/hooks/useScreenReady';
import { useStableActions } from '@/hooks/useStableActions';
import { queryKeys } from '@/lib/query';
import { useQuery } from '@tanstack/react-query';
import { getErrorMessage } from '@/lib/api/client';
import { listFollowUps } from '@/lib/api/followUps';
import { getLife, scheduleItem } from '@/lib/api/life';
import { getMe } from '@/lib/api/me';
import { listMyMemories } from '@/lib/api/memories';
import { getHand } from '@/lib/api/moves';
import { getToday } from '@/lib/api/today';
import { listTools } from '@/lib/api/tools';
import type { FollowUp, Hand, LifeOverview, MemoryItem, Story, TodayCards } from '@/lib/api/types';
import { getStory } from '@/lib/api/story';
import { haptic } from '@/lib/haptics';
import { playMove } from '@/lib/moves';
import { openChatWithPrefill } from '@/lib/navigation';
import { completeTask, dropTask, reopenTask } from '@/lib/tasks';
import {
  type BoardTile,
  buildBoard,
  type Quest,
  type QuestState,
} from '@/lib/todayBoard';

const COULD_NOT_LOAD = "Couldn't load today";
const CLOCK_TICK_MS = 60_000;
const QUESTS_TO_LEAVE_DAY_ONE = 2;
const THOUGHTS_FOR_MIND = 6;

interface DayData {
  cards: TodayCards;
  followUps: FollowUp[];
  hand: Hand | null;
  life: LifeOverview | null;
  quests: QuestState | null;
  firstName: string | null;
  story: Story | null;
}

// The last day the board was dealt in. Later opens that day just show it.
let dealtOn: string | null = null;

const settled = <T,>(result: PromiseSettledResult<T>): T | null =>
  result.status === 'fulfilled' ? result.value : null;

function isBlank(cards: TodayCards, hand: Hand | null): boolean {
  return (
    cards.next_actions.length === 0 &&
    cards.promises.length === 0 &&
    cards.meetings.length === 0 &&
    cards.resurface === null &&
    !hand?.has_played_before
  );
}

/** Where someone new stands. Each quest is read from what really happened. */
async function loadQuests(hand: Hand | null, signal?: AbortSignal): Promise<QuestState | null> {
  const [memories, tools] = await Promise.allSettled([
    listMyMemories({ limit: 1 }, signal),
    listTools(signal),
  ]);
  const state: QuestState = {
    told: (settled(memories)?.total ?? 0) > 0,
    calendar:
      settled(tools)?.some((tool) => tool.slug === 'googlecalendar' && tool.status === 'connected') ??
      false,
    // A few thoughts in, Your mind has something to show.
    played: (settled(memories)?.total ?? 0) >= THOUGHTS_FOR_MIND,
  };
  return Object.values(state).filter(Boolean).length >= QUESTS_TO_LEAVE_DAY_ONE ? null : state;
}

async function loadDay(signal?: AbortSignal): Promise<DayData> {
  const [cards, followUps, hand, life, me, story] = await Promise.allSettled([
    getToday(signal),
    listFollowUps(signal),
    getHand(signal),
    getLife(signal),
    getMe(signal),
    getStory(signal),
  ]);
  if (cards.status === 'rejected') throw cards.reason;
  const loadedHand = settled(hand);
  return {
    cards: cards.value,
    followUps: settled(followUps) ?? [],
    hand: loadedHand,
    life: settled(life),
    quests: isBlank(cards.value, loadedHand) ? await loadQuests(loadedHand, signal) : null,
    firstName: settled(me)?.display_name?.split(' ')[0] ?? null,
    story: settled(story),
  };
}

function finishedToday(life: LifeOverview | null, now: Date): MemoryItem[] {
  const today = now.toDateString();
  return (
    life?.recently_done.filter(
      (item) => item.closed_at !== null && new Date(item.closed_at).toDateString() === today
    ) ?? []
  );
}

function dayAfter(today: string, days: number): string {
  const date = new Date(`${today}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export default function TodayScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  // What the day last showed opens at once from the saved cache, then refreshes behind it.
  const query = useQuery({
    queryKey: queryKeys.today,
    queryFn: ({ signal }) => loadDay(signal),
  });
  const data = query.data ?? null;
  const error = query.error && !data ? getErrorMessage(query.error, COULD_NOT_LOAD) : null;
  const { refetch } = query;
  const load = useCallback(async () => {
    setNow(new Date());
    await refetch();
  }, [refetch]);
  useScreenReady('today', data !== null, !query.isFetchedAfterMount);

  // Dealt in once a day; every later open or reload simply shows the board.
  const dataDay = data?.cards.today ?? null;
  const [seenDay, setSeenDay] = useState<string | null>(null);
  const [deal, setDeal] = useState(false);
  if (dataDay !== null && dataDay !== seenDay) {
    setSeenDay(dataDay);
    setDeal(dealtOn !== dataDay);
  }
  useEffect(() => {
    if (dataDay !== null) dealtOn = dataDay;
  }, [dataDay]);

  // Tabs stay mounted, so check again whenever Today is opened, unless it just did.
  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
      if (query.isStale) void refetch();
      const clock = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
      return () => clearInterval(clock);
    }, [query.isStale, refetch])
  );

  // A tick answers at once; the tile leaves when the reload comes back.
  const act = useCallback(
    async (memoryId: string, work: () => Promise<unknown>, message: string) => {
      setBusyId(memoryId);
      try {
        await work();
        showToast(message);
        await load();
      } catch (actionError) {
        showToast(getErrorMessage(actionError, 'Something went wrong'), 3500);
      } finally {
        setBusyId(null);
      }
    },
    [load]
  );

  const actions = useStableActions<TodayActions>({
    openTasks: () => router.navigate('/(tabs)/tasks'),
    openOnIt: () => router.navigate({ pathname: '/(tabs)/tasks', params: { show: 'onit' } }),
    openQuest: (quest: Quest) => {
      if (quest.id === 'tell') openChatWithPrefill('');
      else if (quest.id === 'calendar') router.push('/tools');
      else router.navigate('/(tabs)/mind');
    },
    playMove,
    openStory: () => router.push('/story'),
    talkAbout: (memory: MemoryItem) =>
      openChatWithPrefill(`I've been thinking about this: "${memory.title || memory.content}". `),
    complete: (memory: MemoryItem) => {
      haptic.success();
      completeTask(memory);
    },
    moveTo: (memory, when) => {
      if (!data) return;
      haptic.light();
      const due = dayAfter(data.cards.today, when === 'tomorrow' ? 1 : 7);
      void act(memory.id, () => scheduleItem(memory.id, { due_on: due }), 'Moved');
    },
    reopen: (memory: MemoryItem) => {
      haptic.selection();
      reopenTask(memory);
    },
    drop: (memory) => {
      haptic.light();
      dropTask(memory);
    },
  });

  const board = useMemo(
    () =>
      data
        ? buildBoard({
            now,
            cards: data.cards,
            followUps: data.followUps,
            hand: data.hand,
            doneToday: finishedToday(data.life, now).length,
            doneItems: finishedToday(data.life, now),
            quests: data.quests,
            firstName: data.firstName,
            story: data.story,
          })
        : null,
    [data, now]
  );

  const renderTile = useCallback(
    (tile: BoardTile) => <TodayTile tile={tile} busyId={busyId} actions={actions} />,
    [actions, busyId]
  );

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true);
              void load().finally(() => setIsRefreshing(false));
            }}
            tintColor={Colors.systemGray}
          />
        }>
        {board ? (
          <>
            <View style={styles.header}>
              <AppText variant="footnote" color="secondary">
                {board.eyebrow}
              </AppText>
              <AppText display="hero">{board.title}</AppText>
            </View>
            <DayRibbon now={now} cards={data?.cards ?? null} />
            <BentoGrid tiles={board.tiles} renderTile={renderTile} deal={deal} />
            {data?.hand && data.hand.moods.length > 0 ? (
              <MoodPicker moods={data.hand.moods} onPlay={playMove} />
            ) : null}
          </>
        ) : error ? (
          <Card style={styles.stateCard}>
            <EmptyState
              compact
              icon={AlertCircleIcon}
              title={COULD_NOT_LOAD}
              message={error !== COULD_NOT_LOAD ? error : undefined}
              actionTitle="Try again"
              onAction={() => void load()}
              style={styles.stateContent}
            />
          </Card>
        ) : (
          <View style={styles.loading}>
            <ActivityIndicator color={Colors.systemGray} />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.groupedBackground,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingBottom: 32,
    flexGrow: 1,
  },
  header: {
    paddingHorizontal: ScreenMargin,
    paddingTop: 4,
    paddingBottom: 12,
  },
  loading: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
  },
  stateCard: {
    marginHorizontal: ScreenMargin,
    marginTop: 16,
  },
  stateContent: {
    paddingVertical: 12,
  },
}));
