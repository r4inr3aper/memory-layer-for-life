/**
 * RoutinesPanel: what Zoop does on a rhythm, as plainly as an alarm list.
 *
 * Each routine is one row: when it runs, big, at the left; what it is and how often in
 * words; and a switch. That is all the list holds. Running it now, its history, editing, and
 * deleting live on the routine's own screen, one tap away. A routine whose last run failed
 * says so in one line, because that needs attention; nothing else about results is here.
 *
 * With none yet, three starters open the chat with the request written out, since asking
 * Zoop is the easiest way to make one. New still opens the form.
 */

import { Clock01Icon } from '@hugeicons/core-free-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ScheduleFormModal } from '@/components/tasks/ScheduleFormModal';
import { AppSwitch, AppText, EmptyState, PressableScale } from '@/components/ui';
import { Tile as Tiles, type TileColor } from '@/constants/colors';
import { continuous, Radius, ScreenMargin } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useScreenReady } from '@/hooks/useScreenReady';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { listSchedules, updateScheduleStatus } from '@/lib/api/schedules';
import type { Page, Schedule } from '@/lib/api/types';
import { bigTime, formatScheduleRule, formatWeekdays, nextRunShort, ruleWeekdays } from '@/lib/formatSchedule';
import { haptic } from '@/lib/haptics';
import { openChatWithPrefill } from '@/lib/navigation';
import { queryClient, queryKeys } from '@/lib/query';
import { useQuery } from '@tanstack/react-query';
import { TilePattern, type PatternName } from '@/components/today/TilePattern';

const PAGE = 100;

const STARTERS: { title: string; prompt: string; color: TileColor; pattern: PatternName }[] = [
  {
    title: 'Every morning at 8, my day in one message',
    prompt: 'Every morning at 8, send me my day in one message: meetings, what is due, and one thing worth doing.',
    color: 'marigold',
    pattern: 'sunburst',
  },
  {
    title: 'Sunday evening, plan my week',
    prompt: 'Every Sunday at 7 pm, help me plan the week ahead.',
    color: 'lilac',
    pattern: 'stars',
  },
  {
    title: 'Friday, remind me to call home',
    prompt: 'Every Friday at 6 pm, remind me to call home.',
    color: 'mint',
    pattern: 'waves',
  },
];

/** The word under the time: "Mon", "Weekdays", "Daily", "Day 1", "Once", "Every 4 h". */
function rhythmWord(task: Schedule): string {
  switch (task.frequency) {
    case 'daily':
      return 'Daily';
    case 'weekly': {
      const days = ruleWeekdays(task);
      if (days.length === 1) return days[0].slice(0, 3).replace(/^./, (c) => c.toUpperCase());
      const words = formatWeekdays(days);
      return words === 'Every day' ? 'Daily' : words.startsWith('Every ') ? `${days.length} days` : words;
    }
    case 'monthly':
      return task.day_of_month ? `Day ${task.day_of_month}` : 'Monthly';
    case 'once':
      return 'Once';
    default:
      return `Every ${task.interval_hours ?? 1} h`;
  }
}

export function RoutinesPanel({
  isAdding,
  onAddingChange,
}: {
  isAdding: boolean;
  onAddingChange: (adding: boolean) => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();
  const query = useQuery({
    queryKey: queryKeys.schedules,
    queryFn: ({ signal }) => listSchedules({ limit: PAGE }, signal),
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [updating, setUpdating] = useState<string | null>(null);
  const routines = query.data?.items ?? null;
  useScreenReady('routines', routines !== null, !query.isFetchedAfterMount);

  // Back from a routine's own screen (run, edit, delete), the list checks again at once.
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch])
  );

  const replace = (updated: Schedule) =>
    queryClient.setQueryData<Page<Schedule>>(queryKeys.schedules, (current) =>
      current
        ? { ...current, items: current.items.map((item) => (item.id === updated.id ? updated : item)) }
        : current
    );

  const toggle = async (task: Schedule, on: boolean) => {
    haptic.selection();
    track('routine_toggled', { on, frequency: task.frequency });
    setUpdating(task.id);
    replace({ ...task, status: on ? 'active' : 'paused' });
    try {
      replace(await updateScheduleStatus(task.id, on ? 'active' : 'paused'));
    } catch (error) {
      replace(task);
      showToast(getErrorMessage(error, 'Could not change the routine'));
    } finally {
      setUpdating(null);
    }
  };

  const live = (routines ?? []).filter((task) => task.status === 'active' || task.status === 'paused');
  const ended = (routines ?? []).filter((task) => task.status === 'cancelled' || task.status === 'completed');

  return (
    <>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true);
              void refetch().finally(() => setIsRefreshing(false));
            }}
            tintColor={Colors.secondaryLabel}
          />
        }>
        {routines === null ? (
          query.error ? (
            <EmptyState
              icon={Clock01Icon}
              title="Couldn't load your routines"
              message={getErrorMessage(query.error, 'Try again in a moment.')}
              actionTitle="Try again"
              onAction={() => void refetch()}
            />
          ) : (
            <ActivityIndicator style={styles.spinner} color={Colors.secondaryLabel} />
          )
        ) : live.length === 0 && ended.length === 0 ? (
          <View style={styles.empty}>
            <AppText display="title">Nothing on a rhythm yet</AppText>
            <AppText variant="subheadline" color="secondary">
              Tell Zoop what to do and when. Try one of these:
            </AppText>
            {STARTERS.map((starter) => (
              <PressableScale
                key={starter.title}
                onPress={() => {
                  track('routine_starter', { which: starter.color });
                  openChatWithPrefill(starter.prompt);
                }}
                accessibilityRole="button"
                style={[styles.starter, continuous, { backgroundColor: Tiles[starter.color].surface }]}>
                <TilePattern name={starter.pattern} ink={Tiles[starter.color].on} seed={starter.title} />
                <AppText variant="headline" color={Tiles[starter.color].on}>
                  {starter.title}
                </AppText>
              </PressableScale>
            ))}
          </View>
        ) : (
          <>
            <View style={[styles.group, continuous]}>
              {live.map((task, index) => (
                <RoutineRow
                  key={task.id}
                  task={task}
                  first={index === 0}
                  busy={updating === task.id}
                  onOpen={() => router.push({ pathname: '/schedules/[id]', params: { id: task.id } })}
                  onToggle={(on) => void toggle(task, on)}
                />
              ))}
            </View>
            {ended.length ? (
              <>
                <AppText variant="footnote" weight="600" color="secondary" style={styles.heading}>
                  FINISHED
                </AppText>
                <View style={[styles.group, continuous]}>
                  {ended.map((task, index) => (
                    <RoutineRow
                      key={task.id}
                      task={task}
                      first={index === 0}
                      busy={false}
                      onOpen={() => router.push({ pathname: '/schedules/[id]', params: { id: task.id } })}
                    />
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}
      </ScrollView>
      <ScheduleFormModal
        visible={isAdding}
        onClose={() => onAddingChange(false)}
        onSaved={(schedule) => {
          onAddingChange(false);
          track('routine_created', { frequency: schedule.frequency, via: 'form' });
          queryClient.setQueryData<Page<Schedule>>(queryKeys.schedules, (current) =>
            current ? { ...current, items: [schedule, ...current.items.filter((item) => item.id !== schedule.id)] } : current
          );
          void refetch();
        }}
      />
    </>
  );
}

function RoutineRow({
  task,
  first,
  busy,
  onOpen,
  onToggle,
}: {
  task: Schedule;
  first: boolean;
  busy: boolean;
  onOpen: () => void;
  onToggle?: (on: boolean) => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const on = task.status === 'active';
  const { time, suffix } = bigTime(task.local_time);
  const failed = task.last_run_status === 'failed';
  const next =
    on && task.next_run_local
      ? `Next: ${nextRunShort(task.next_run_local)}`
      : task.status === 'paused'
        ? 'Paused'
        : task.status === 'completed'
          ? 'Done'
          : 'Stopped';
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${task.title}. ${formatScheduleRule(task)}. ${next}`}
      accessibilityHint="Run it now, see what it did, or change it"
      style={({ pressed }) => [styles.row, !first && styles.rowDivider, pressed && styles.rowPressed]}>
      <View style={[styles.when, !on && styles.dim]}>
        <View style={styles.timeLine}>
          <AppText display="number" style={styles.time}>
            {time}
          </AppText>
          {suffix ? (
            <AppText variant="footnote" weight="700" color="secondary">
              {suffix}
            </AppText>
          ) : null}
        </View>
        <AppText variant="caption1" weight="700" color={on ? Colors.tint : 'tertiary'}>
          {rhythmWord(task).toUpperCase()}
        </AppText>
      </View>
      <View style={[styles.what, !on && styles.dim]}>
        <AppText variant="headline" numberOfLines={2}>
          {task.title}
        </AppText>
        <AppText variant="footnote" color="secondary" numberOfLines={1}>
          {next}
        </AppText>
        {failed ? (
          <View style={styles.failed}>
            <View style={styles.failedDot} />
            <AppText variant="footnote" color="destructive" numberOfLines={1}>
              Last run failed
            </AppText>
          </View>
        ) : null}
      </View>
      {onToggle ? (
        <AppSwitch
          value={on}
          onValueChange={onToggle}
          disabled={busy}
          accessibilityLabel={`${task.title} on`}
        />
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    scroll: {
      flex: 1,
    },
    content: {
      paddingHorizontal: ScreenMargin,
      paddingTop: 4,
      paddingBottom: 32,
    },
    spinner: {
      marginTop: 48,
    },
    heading: {
      marginTop: 22,
      marginBottom: 8,
      marginLeft: 4,
      letterSpacing: 0.3,
    },
    group: {
      borderRadius: Radius.lg,
      backgroundColor: Colors.secondaryGroupedBackground,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: 16,
      paddingVertical: 14,
      minHeight: 76,
    },
    rowDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    rowPressed: {
      backgroundColor: Colors.cellPressed,
    },
    when: {
      width: 92,
    },
    timeLine: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 3,
    },
    time: {
      fontSize: 30,
      lineHeight: 33,
    },
    what: {
      flex: 1,
      gap: 2,
    },
    dim: {
      opacity: 0.45,
    },
    failed: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 2,
    },
    failedDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: Colors.systemRed,
    },
    empty: {
      gap: 10,
      paddingTop: 24,
    },
    starter: {
      minHeight: 64,
      borderRadius: 20,
      paddingHorizontal: 16,
      paddingVertical: 14,
      justifyContent: 'center',
      overflow: 'hidden',
    },
  })
);
