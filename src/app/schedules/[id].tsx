/**
 * Routine Screen ('/schedules/[id]')
 *
 * One routine, read top to bottom: when it runs, large, with a switch; what it does; Run
 * now; where results go; and what it did, newest first. Edit is in the bar, Delete at the end.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AppSwitch,
  AppText,
  Button,
  EmptyState,
  ListRow,
  ListSection,
  PressableScale,
  ScreenHeader,
  useScrollY,
} from '@/components/ui';
import { ScheduleFormModal } from '@/components/tasks/ScheduleFormModal';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Hairline, Radius, ScreenMargin, continuous } from '@/constants/theme';
import { showToast } from '@/context/ToastContext';
import { useRequireSession } from '@/hooks/useRequireSession';
import { ApiError, getErrorMessage, isAbortError } from '@/lib/api/client';
import {
  deleteSchedule,
  getSchedule,
  listScheduleRuns,
  startScheduleRun,
  updateScheduleStatus,
  waitForScheduleRun,
} from '@/lib/api/schedules';
import { listThreads } from '@/lib/api/threads';
import type { Schedule, ScheduleRun, ScheduleStatus } from '@/lib/api/types';
import { confirmAsync } from '@/lib/dialogs';
import { bigTime, deviceTimezone, formatScheduleRule, formatTimezone, nextRunShort } from '@/lib/formatSchedule';
import { formatRelativeTime } from '@/lib/formatTime';
import { openChatThread } from '@/lib/navigation';
import { DELIVERY_OPTIONS } from '@/lib/scheduleForm';
import { Hues } from '@/constants/colors';

const RUNS_PAGE_LIMIT = 20;

type Action = 'run' | 'toggle' | 'delete';

const STATUS_LABEL: Record<ScheduleStatus, string> = {
  active: 'On',
  paused: 'Paused',
  cancelled: 'Stopped',
  completed: 'Finished',
};

const RUN_STATUS: Record<ScheduleRun['status'], { label: string; color: string }> = {
  running: { label: 'Running', color: Hues.blue },
  succeeded: { label: 'Done', color: Hues.green },
  failed: { label: 'Failed', color: Hues.red },
  skipped: { label: 'Skipped', color: Hues.orange },
};

export default function ScheduleDetailScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const hasSession = useRequireSession();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { scrollY, onScroll } = useScrollY();
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [runs, setRuns] = useState<ScheduleRun[]>([]);
  const [runsTotal, setRunsTotal] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [busy, setBusy] = useState<Action | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  // Cancels run polling when the screen goes away.
  const pollRef = useRef<AbortController | null>(null);

  useEffect(() => () => pollRef.current?.abort(), []);

  const load = useCallback(
    (signal?: AbortSignal) => {
      if (!id) return Promise.resolve();
      return Promise.all([
        getSchedule(id, signal),
        listScheduleRuns(id, { limit: RUNS_PAGE_LIMIT, offset: 0 }, signal),
      ])
        .then(([loaded, page]) => {
          setSchedule(loaded);
          setRuns(page.items);
          setRunsTotal(page.total);
          setStatus('ready');
        })
        .catch((error) => {
          if (isAbortError(error, signal)) return;
          if (error instanceof ApiError && error.status === 404) {
            setStatus('missing');
            return;
          }
          console.error('Failed to load the routine:', error);
          setErrorMessage(getErrorMessage(error, 'Could not load this routine'));
          setStatus((current) => (current === 'ready' ? current : 'error'));
        });
    },
    [id]
  );

  // Reload whenever the screen is shown, so runs that finished meanwhile appear.
  useFocusEffect(
    useCallback(() => {
      if (!hasSession) return undefined;
      const controller = new AbortController();
      void load(controller.signal);
      return () => controller.abort();
    }, [hasSession, load])
  );

  const handleRefresh = () => {
    setIsRefreshing(true);
    void load().finally(() => setIsRefreshing(false));
  };

  const handleLoadMore = () => {
    if (!id || isLoadingMore || runs.length >= runsTotal) return;
    setIsLoadingMore(true);
    listScheduleRuns(id, { limit: RUNS_PAGE_LIMIT, offset: runs.length })
      .then((page) => {
        setRuns((current) => {
          const seen = new Set(current.map((run) => run.id));
          return [...current, ...page.items.filter((run) => !seen.has(run.id))];
        });
        setRunsTotal(page.total);
      })
      .catch((error) => showToast(getErrorMessage(error, 'Could not load more runs')))
      .finally(() => setIsLoadingMore(false));
  };

  const act = async (action: Action, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(action);
    try {
      await work();
    } catch (error) {
      if (isAbortError(error, pollRef.current?.signal)) return;
      console.error(`Schedule ${action} failed:`, error);
      showToast(getErrorMessage(error, 'Something went wrong'), 3500);
    } finally {
      setBusy(null);
    }
  };

  const handleRunNow = () =>
    act('run', async () => {
      if (!schedule) return;
      const confirmed = await confirmAsync({
        title: 'Run now?',
        message: `${schedule.title} will run once now. Its next scheduled run doesn't change.`,
        confirmText: 'Run now',
      });
      if (!confirmed) return;
      const started = await startScheduleRun(schedule.id);
      showToast('Running…');
      await load();
      pollRef.current?.abort();
      const controller = new AbortController();
      pollRef.current = controller;
      const finished = await waitForScheduleRun(schedule.id, started, {
        signal: controller.signal,
      });
      await load();
      if (finished.status === 'succeeded') showToast('Run finished');
      else if (finished.status === 'failed') {
        showToast(finished.error_message ?? 'The run failed', 3500);
      } else showToast('Still running. Pull to refresh later.');
    });

  const handleTogglePause = () =>
    act('toggle', async () => {
      if (!schedule) return;
      const next: ScheduleStatus = schedule.status === 'active' ? 'paused' : 'active';
      setSchedule(await updateScheduleStatus(schedule.id, next));
      showToast(next === 'paused' ? 'Paused' : 'Resumed');
    });

  const handleDelete = () =>
    act('delete', async () => {
      if (!schedule) return;
      const confirmed = await confirmAsync({
        title: 'Delete this routine?',
        message: "It stops for good and its history goes. Results already in its chat stay. This can't be undone.",
        confirmText: 'Delete',
        destructive: true,
      });
      if (!confirmed) return;
      await deleteSchedule(schedule.id);
      showToast('Routine deleted');
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)/tasks');
    });

  /** A routine posts into a chat of its own, made with its first result. */
  const openRoutineChat = async () => {
    try {
      const chats = await listThreads({ kind: 'routine', limit: 100 });
      const own = chats.items.find((thread) => thread.scheduled_task_id === schedule?.id);
      if (own) openChatThread(own.id);
      else showToast('Its chat starts with its first result');
    } catch (error) {
      showToast(getErrorMessage(error, 'Could not open the chat'));
    }
  };

  if (!hasSession) {
    return <View style={styles.safeArea} />;
  }

  const isReady = status === 'ready' && schedule !== null;
  const canEdit = isReady && schedule.status !== 'cancelled';

  const header = schedule ? (
    <ScheduleSummary
      schedule={schedule}
      busy={busy}
      onRunNow={handleRunNow}
      onTogglePause={handleTogglePause}
      onOpenChat={runsTotal > 0 ? () => void openRoutineChat() : null}
      runsTotal={runsTotal}
    />
  ) : null;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader
        title={isReady ? schedule.title : 'Routine'}
        fallbackHref="/(tabs)/tasks"
        scrollY={isReady ? scrollY : undefined}
        right={
          canEdit ? (
            <PressableScale
              onPress={() => setIsEditOpen(true)}
              disabled={busy !== null}
              accessibilityRole="button"
              style={styles.editButton}>
              <AppText variant="body" color="tint">
                Edit
              </AppText>
            </PressableScale>
          ) : undefined
        }
      />

      {status === 'loading' ? (
        <ActivityIndicator style={styles.spinner} color={Colors.secondaryLabel} />
      ) : status === 'missing' ? (
        <EmptyState
          title="This routine no longer exists"
          message="It may have been deleted."
          style={styles.centered}
        />
      ) : status === 'error' ? (
        <EmptyState
          title={errorMessage}
          actionTitle="Try again"
          onAction={() => {
            setStatus('loading');
            void load();
          }}
          style={styles.centered}
        />
      ) : (
        <Animated.FlatList
          data={runs}
          keyExtractor={(run) => run.id}
          onScroll={onScroll}
          scrollEventThrottle={16}
          ListHeaderComponent={header ?? undefined}
          contentContainerStyle={styles.listContent}
          renderItem={({ item, index }) => (
            <RunRow
              run={item}
              isFirst={index === 0}
              isLast={index === runs.length - 1}
              isExpanded={expandedRunId === item.id}
              onToggle={() => setExpandedRunId((current) => (current === item.id ? null : item.id))}
              onOpenInChat={item.chat_message_id ? () => void openRoutineChat() : null}
            />
          )}
          ItemSeparatorComponent={RunSeparator}
          ListEmptyComponent={
            <View style={[styles.runCell, styles.runFirst, styles.runLast, styles.noRuns]}>
              <AppText variant="subheadline" color="secondary">
                Nothing yet. Run it now to see what it does.
              </AppText>
            </View>
          }
          ListFooterComponent={
            <>
              {isLoadingMore ? (
                <ActivityIndicator style={styles.spinner} color={Colors.secondaryLabel} />
              ) : null}
              <ListSection style={styles.deleteSection}>
                <ListRow
                  title="Delete routine"
                  destructive
                  action
                  accessory={busy === 'delete' ? <ActivityIndicator size="small" color={Colors.secondaryLabel} /> : undefined}
                  disabled={busy !== null && busy !== 'delete'}
                  onPress={handleDelete}
                />
              </ListSection>
            </>
          }
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={Colors.secondaryLabel}
              colors={[Colors.tint]}
            />
          }
        />
      )}

      <ScheduleFormModal
        visible={isEditOpen}
        schedule={schedule}
        onClose={() => setIsEditOpen(false)}
        onSaved={(saved) => {
          setSchedule(saved);
          void load();
        }}
      />
    </SafeAreaView>
  );
}

function ScheduleSummary({
  schedule,
  busy,
  runsTotal,
  onRunNow,
  onTogglePause,
  onOpenChat,
}: {
  schedule: Schedule;
  busy: Action | null;
  runsTotal: number;
  onRunNow: () => void;
  onTogglePause: () => void;
  onOpenChat: (() => void) | null;
}) {
  const styles = useStyles();
  const canPause = schedule.status === 'active' || schedule.status === 'paused';
  const isLive = schedule.status === 'active';
  const { time, suffix } = bigTime(schedule.local_time);
  const delivery =
    DELIVERY_OPTIONS.find((option) => option.value === schedule.delivery)?.label ?? 'Chat';
  const otherTimezone = schedule.timezone !== deviceTimezone();
  const status =
    isLive && schedule.next_run_local
      ? `Next: ${nextRunShort(schedule.next_run_local)}`
      : STATUS_LABEL[schedule.status];

  return (
    <View>
      <View style={styles.top}>
        <View style={[styles.timeRow, !isLive && styles.dim]}>
          <View style={styles.time}>
            <AppText display="poster">{time}</AppText>
            {suffix ? (
              <AppText variant="title3" weight="700" color="secondary">
                {suffix}
              </AppText>
            ) : null}
          </View>
          {canPause ? (
            <AppSwitch
              value={isLive}
              onValueChange={onTogglePause}
              disabled={busy !== null}
              accessibilityLabel={`${schedule.title} on`}
            />
          ) : null}
        </View>
        <AppText variant="title2" weight="700">
          {schedule.title}
        </AppText>
        <AppText variant="subheadline" color="secondary">
          {`${formatScheduleRule(schedule)}${otherTimezone ? ` · ${formatTimezone(schedule.timezone)}` : ''}`}
        </AppText>
        <AppText variant="subheadline" color={isLive ? 'tint' : 'secondary'} weight="600">
          {status}
        </AppText>
        {schedule.status !== 'cancelled' ? (
          <Button
            title={busy === 'run' ? 'Running…' : 'Run now'}
            variant="filled"
            size="large"
            block
            loading={busy === 'run'}
            disabled={busy !== null && busy !== 'run'}
            onPress={onRunNow}
            analyticsId="routine_run"
            containerStyle={styles.runNow}
          />
        ) : null}
      </View>

      <ListSection header="What it does">
        <View style={styles.taskCell}>
          <AppText variant="body">{schedule.task}</AppText>
        </View>
      </ListSection>

      <ListSection>
        <ListRow
          title="Results go to"
          value={schedule.delivery === 'chat' ? 'Its own chat' : schedule.delivery_target ?? delivery}
          accessory={onOpenChat ? 'chevron' : 'none'}
          onPress={onOpenChat ?? undefined}
        />
      </ListSection>

      {runsTotal > 0 ? (
        <AppText variant="footnote" color="secondary" style={styles.historyHeader}>
          {`WHAT IT DID · ${runsTotal}`}
        </AppText>
      ) : null}
    </View>
  );
}

function RunRow({
  run,
  isFirst,
  isLast,
  isExpanded,
  onToggle,
  onOpenInChat,
}: {
  run: ScheduleRun;
  /** The history is one inset group: its first and last rows round its corners. */
  isFirst: boolean;
  isLast: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  onOpenInChat: (() => void) | null;
}) {
  const styles = useStyles();
  const [pressed, setPressed] = useState(false);
  const state = RUN_STATUS[run.status];
  const text = run.status === 'succeeded' ? run.summary : run.error_message;
  return (
    <Animated.View
      style={[
        styles.runCell,
        isFirst && styles.runFirst,
        isLast && styles.runLast,
        pressed ? styles.cellPressed : styles.cellIdle,
      ]}>
      <Pressable
        style={styles.runMain}
        onPress={onToggle}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        disabled={!text}
        unstable_pressDelay={40}
        pressRetentionOffset={16}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}>
        <View style={styles.runHeader}>
          <View style={[styles.runDot, { backgroundColor: state.color }]} />
          <AppText variant="headline">{state.label}</AppText>
          <AppText variant="footnote" color="secondary" numberOfLines={1} style={styles.runMeta}>
            {run.trigger === 'manual' ? 'Run manually' : 'Scheduled'} ·{' '}
            {formatRelativeTime(run.scheduled_for ?? run.started_at)}
          </AppText>
        </View>
        {text ? (
          <AppText variant="subheadline" numberOfLines={isExpanded ? undefined : 3}>
            {text}
          </AppText>
        ) : null}
      </Pressable>
      {onOpenInChat && run.status !== 'skipped' ? (
        <Button
          title="Open in chat"
          variant="plain"
          size="small"
          onPress={onOpenInChat}
          containerStyle={styles.openInChat}
        />
      ) : null}
    </Animated.View>
  );
}

/** The hairline between runs, inset from the group's leading edge like ListSection's. */
function RunSeparator() {
  const styles = useStyles();
  return (
    <View style={styles.separatorTrack}>
      <View style={styles.separator} />
    </View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.groupedBackground,
  },
  spinner: {
    marginVertical: 24,
  },
  centered: {
    flex: 1,
  },
  editButton: {
    paddingHorizontal: 4,
    paddingVertical: 10,
  },
  listContent: {
    paddingBottom: 32,
  },
  top: {
    marginHorizontal: ScreenMargin + 4,
    marginTop: 4,
    marginBottom: 8,
    gap: 4,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  time: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  dim: {
    opacity: 0.45,
  },
  runNow: {
    marginTop: 14,
  },
  deleteSection: {
    marginTop: 24,
  },
  detailCell: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 2,
  },
  taskCell: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  historyHeader: {
    paddingHorizontal: ScreenMargin + 16,
    marginBottom: 7,
    letterSpacing: 0.2,
  },
  runCell: {
    marginHorizontal: ScreenMargin,
    backgroundColor: Colors.secondaryGroupedBackground,
    transitionProperty: 'backgroundColor',
    transitionTimingFunction: 'ease-out',
  },
  runFirst: {
    ...continuous,
    borderTopLeftRadius: Radius.md,
    borderTopRightRadius: Radius.md,
  },
  runLast: {
    ...continuous,
    borderBottomLeftRadius: Radius.md,
    borderBottomRightRadius: Radius.md,
  },
  // Highlight at once on touch down; fade out after release, as ListRow does.
  cellPressed: {
    backgroundColor: Colors.cellPressed,
    transitionDuration: 0,
  },
  cellIdle: {
    backgroundColor: Colors.secondaryGroupedBackground,
    transitionDuration: 350,
  },
  runMain: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 4,
  },
  runHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  runDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  runMeta: {
    flex: 1,
  },
  openInChat: {
    alignSelf: 'flex-start',
    marginLeft: 12,
    marginTop: -6,
    marginBottom: 6,
  },
  noRuns: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  separatorTrack: {
    marginHorizontal: ScreenMargin,
    backgroundColor: Colors.secondaryGroupedBackground,
  },
  separator: {
    height: Hairline,
    marginLeft: 16,
    backgroundColor: Colors.separator,
  },
}));
