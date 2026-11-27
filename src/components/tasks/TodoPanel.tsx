/**
 * TodoPanel: the To do page, a list you can read at a glance. Today, Soon, and Anytime, then
 * Completed folded at the end, where a tap on the filled circle brings a task back. Ticking
 * fills the circle, strikes the words, and moves the task to Completed, with Undo; nobody
 * waits on the network. Tapping a task opens the task, never a memory.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated from 'react-native-reanimated';
import { HugeiconsIcon } from '@hugeicons/react-native';
import { ArrowDown01Icon, ArrowUp01Icon, CheckmarkCircle02Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { AppText, EmptyState } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Hairline, Motion, Radius, ScreenMargin, continuous } from '@/constants/theme';
import { useScreenReady } from '@/hooks/useScreenReady';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { getLife } from '@/lib/api/life';
import type { LifeOverview, MemoryItem } from '@/lib/api/types';
import { haptic } from '@/lib/haptics';
import { dueLabel, isoDate, reminderLabel } from '@/lib/life';
import { queryKeys } from '@/lib/query';
import { completeTask, refreshTasks, reopenTask } from '@/lib/tasks';
import { useQuery } from '@tanstack/react-query';
import { TaskSheet } from './TaskSheet';
import { TodoEditorModal } from './TodoEditorModal';

const DONE_SHOWN = 30;
// Long enough to see the circle fill and the words strike before the row moves.
const TICK_MS = 320;

export interface TodoPanelProps {
  /** Whether the new to-do sheet is open (the page's New button opens it). */
  isAdding: boolean;
  onAddingChange: (isAdding: boolean) => void;
}

/** Each open task once, in the three groups the page shows. */
export function taskGroups(life: LifeOverview): { title: string; items: MemoryItem[] }[] {
  const seen = new Set<string>();
  const once = (items: MemoryItem[]) =>
    items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  const today = once([...life.overdue, ...life.due_today]);
  const soon = once([...life.upcoming, ...life.later]);
  const anytime = once([...life.someday, ...life.reminders]);
  return [
    { title: 'Today', items: today },
    { title: 'Soon', items: soon },
    { title: 'Anytime', items: anytime },
  ].filter((group) => group.items.length > 0);
}

export function TodoPanel({ isAdding, onAddingChange }: TodoPanelProps) {
  const styles = useStyles();
  const Colors = usePalette();
  // The list opens at once from the saved cache, then refreshes behind it.
  const query = useQuery({ queryKey: queryKeys.life, queryFn: ({ signal }) => getLife(signal) });
  const life = query.data ?? null;
  const error = query.error && !life ? getErrorMessage(query.error, "Couldn't load your list") : null;
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [editing, setEditing] = useState<MemoryItem | null>(null);
  const [showDone, setShowDone] = useState(false);
  useScreenReady('tasks', life !== null, !query.isFetchedAfterMount);

  const { refetch, isStale } = query;
  useFocusEffect(
    useCallback(() => {
      if (isStale) void refetch();
    }, [isStale, refetch])
  );

  const groups = useMemo(() => (life ? taskGroups(life) : []), [life]);
  const today = life?.today ?? isoDate(new Date());
  const done = life?.recently_done ?? [];

  const finish = (item: MemoryItem) => {
    haptic.success();
    track('todo_action', { action: 'done' });
    completeTask(item);
  };

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true);
              void refreshTasks().finally(() => setIsRefreshing(false));
            }}
            tintColor={Colors.secondaryLabel}
          />
        }>
        {error ? (
          <EmptyState
            icon={CheckmarkCircle02Icon}
            title="Couldn't load your list"
            message={error}
            actionTitle="Try again"
            onAction={() => void refetch()}
          />
        ) : life === null ? (
          <ActivityIndicator style={styles.spinner} color={Colors.secondaryLabel} />
        ) : groups.length === 0 ? (
          <EmptyState
            icon={CheckmarkCircle02Icon}
            title={done.length ? 'All done' : 'Nothing to do'}
            message="Tap New, or tell Zoop."
          />
        ) : (
          groups.map((group) => (
            <View key={group.title} style={styles.group}>
              <View style={styles.groupHeading}>
                <AppText display="title">{group.title}</AppText>
                <AppText variant="subheadline" color="tertiary">
                  {group.items.length}
                </AppText>
              </View>
              <View style={[styles.card, continuous]}>
                {group.items.map((item, index) => (
                  <TaskRow
                    key={item.id}
                    first={index === 0}
                    item={item}
                    today={today}
                    onDone={() => finish(item)}
                    onOpen={() => setEditing(item)}
                  />
                ))}
              </View>
            </View>
          ))
        )}

        {done.length ? (
          <View style={styles.group}>
            <Pressable
              onPress={() => {
                haptic.selection();
                setShowDone((open) => !open);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded: showDone }}
              style={styles.doneHeading}>
              <AppText display="title" color="secondary">
                Completed
              </AppText>
              <AppText variant="subheadline" color="tertiary">
                {done.length}
              </AppText>
              <View style={styles.doneChevron}>
                <HugeiconsIcon
                  icon={showDone ? ArrowUp01Icon : ArrowDown01Icon}
                  size={18}
                  color={Colors.tertiaryLabel}
                  strokeWidth={2.2}
                />
              </View>
            </Pressable>
            {showDone ? (
              <View style={[styles.card, continuous]}>
                {done.slice(0, DONE_SHOWN).map((item, index) => (
                  <DoneRow key={item.id} first={index === 0} item={item} today={today} />
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <TodoEditorModal
        visible={isAdding}
        onClose={() => onAddingChange(false)}
        onSaved={() => {
          onAddingChange(false);
          void refreshTasks();
        }}
      />
      <TaskSheet item={editing} today={today} onClose={() => setEditing(null)} />
    </View>
  );
}

function TaskRow({
  item,
  first,
  today,
  onDone,
  onOpen,
}: {
  item: MemoryItem;
  first: boolean;
  today: string;
  onDone: () => void;
  onOpen: () => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const [checked, setChecked] = useState(false);
  const title = item.title || item.content;
  const overdue = item.due_on !== null && item.due_on < today;
  const when = item.remind_at
    ? reminderLabel(item.remind_at)
    : item.due_on && item.due_on !== today
      ? dueLabel(item.due_on, today)
      : null;
  return (
    <View style={[styles.row, !first && styles.rowDivider]}>
      <Pressable
        onPress={() => {
          if (checked) return;
          setChecked(true);
          haptic.success();
          setTimeout(onDone, TICK_MS);
        }}
        hitSlop={{ top: 12, bottom: 12, left: 16, right: 8 }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={`Mark ${title} done`}>
        <Animated.View style={[styles.circle, checked && styles.circleOn]}>
          {checked ? <HugeiconsIcon icon={Tick02Icon} size={14} color={Colors.white} strokeWidth={3} /> : null}
        </Animated.View>
      </Pressable>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        style={({ pressed }) => [styles.rowBody, pressed && styles.rowPressed]}>
        <AppText variant="body" color={checked ? 'tertiary' : 'primary'} style={[styles.rowTitle, checked && styles.struck]}>
          {title}
        </AppText>
        {when ? (
          <AppText variant="footnote" weight="500" color={overdue ? 'destructive' : 'secondary'}>
            {when}
          </AppText>
        ) : null}
      </Pressable>
    </View>
  );
}

/** A finished task. A tap on the filled circle brings it back. */
function DoneRow({ item, first, today }: { item: MemoryItem; first: boolean; today: string }) {
  const styles = useStyles();
  const Colors = usePalette();
  const title = item.title || item.content;
  const finished = item.closed_at ? dueLabel(isoDate(new Date(item.closed_at)), today) : null;
  return (
    <View style={[styles.row, !first && styles.rowDivider]}>
      <Pressable
        onPress={() => {
          haptic.light();
          reopenTask(item);
        }}
        hitSlop={{ top: 12, bottom: 12, left: 16, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel={`Bring back ${title}`}>
        <View style={[styles.circle, styles.circleOn]}>
          <HugeiconsIcon icon={Tick02Icon} size={14} color={Colors.white} strokeWidth={3} />
        </View>
      </Pressable>
      <View style={styles.rowBody}>
        <AppText variant="body" color="tertiary" numberOfLines={1} style={[styles.rowTitle, styles.struck]}>
          {title}
        </AppText>
        {finished ? (
          <AppText variant="footnote" color="tertiary">
            {finished}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    content: {
      paddingTop: 4,
      paddingBottom: 32,
    },
    spinner: {
      marginVertical: 32,
    },
    group: {
      marginHorizontal: ScreenMargin,
      marginBottom: 20,
    },
    groupHeading: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
      marginBottom: 8,
    },
    card: {
      borderRadius: Radius.lg,
      backgroundColor: Colors.secondaryGroupedBackground,
      overflow: 'hidden',
    },
    row: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingLeft: 14,
    },
    rowDivider: {
      borderTopWidth: Hairline,
      borderTopColor: Colors.separator,
    },
    circle: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: Colors.systemGray3,
      alignItems: 'center',
      justifyContent: 'center',
      transitionProperty: ['backgroundColor', 'borderColor'],
      transitionDuration: Motion.duration.small,
      transitionTimingFunction: Motion.css.easeOut,
    },
    circleOn: {
      backgroundColor: Colors.tint,
      borderColor: Colors.tint,
    },
    rowBody: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 14,
      paddingRight: 14,
    },
    rowPressed: {
      opacity: 0.55,
    },
    rowTitle: {
      flex: 1,
    },
    struck: {
      textDecorationLine: 'line-through',
    },
    doneHeading: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 8,
      minHeight: 44,
      paddingHorizontal: 4,
    },
    doneChevron: {
      marginLeft: 'auto',
      alignSelf: 'center',
    },
  })
);

export default TodoPanel;
