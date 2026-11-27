/**
 * The Tasks tab: one page, with To do, Routines, and On it behind a control at the top. A
 * swipe leaves the tab for Moves or You. New adds to the list on screen, and only that list.
 * Another screen can open a list with `show` (`routines`, `onit`).
 */

import { Add01Icon } from '@hugeicons/core-free-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { OnItPanel } from '@/components/tasks/OnItPanel';
import { RoutinesPanel } from '@/components/tasks/RoutinesPanel';
import { TodoPanel } from '@/components/tasks/TodoPanel';
import { AppText, Button, SegmentedControl } from '@/components/ui';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles } from '@/context/ThemeContext';
import { listFollowUps } from '@/lib/api/followUps';
import { queryKeys } from '@/lib/query';
import { useQuery } from '@tanstack/react-query';

export type TasksSegment = 'todo' | 'schedules' | 'onit';

const SEGMENT_LABELS: Record<TasksSegment, string> = {
  todo: 'To do',
  schedules: 'Routines',
  onit: 'On it',
};

const NEW_LABELS: Record<TasksSegment, string> = {
  todo: 'New to-do',
  schedules: 'New routine',
  onit: 'Ask Zoop to stay on something',
};

export function TasksPage() {
  const styles = useStyles();
  const router = useRouter();
  const [segment, setSegment] = useState<TasksSegment>('todo');
  const [isAdding, setIsAdding] = useState(false);

  // A param picks the list once, then is cleared, so it never overrules the user's choice.
  const { show } = useLocalSearchParams<{ show?: string }>();
  const [appliedShow, setAppliedShow] = useState<string | undefined>(undefined);
  if (show !== appliedShow) {
    setAppliedShow(show);
    if (show === 'routines') setSegment('schedules');
    if (show === 'onit') setSegment('onit');
  }
  useEffect(() => {
    if (show) router.setParams({ show: undefined });
  }, [show, router]);

  // The same cached list On it shows, so the badge is right before that page is opened.
  const followUps = useQuery({
    queryKey: queryKeys.followUps,
    queryFn: ({ signal }) => listFollowUps(signal),
  });
  const onItCount = followUps.data?.filter((item) => item.status === 'open').length ?? 0;

  const segments = (Object.keys(SEGMENT_LABELS) as TasksSegment[]).map((value) => ({
    value,
    label: SEGMENT_LABELS[value],
    badge: value === 'onit' && onItCount ? onItCount : undefined,
  }));

  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <View style={styles.titleRow}>
          <AppText display="hero" numberOfLines={1} style={styles.title}>
            {SEGMENT_LABELS[segment]}
          </AppText>
          <Button
            title="New"
            icon={Add01Icon}
            variant="tinted"
            size="small"
            onPress={() => setIsAdding(true)}
            accessibilityLabel={NEW_LABELS[segment]}
            analyticsId={`new_${segment}`}
          />
        </View>
        <SegmentedControl
          segments={segments}
          value={segment}
          onChange={setSegment}
          style={styles.segments}
        />
      </View>

      {segment === 'todo' ? (
        <TodoPanel isAdding={isAdding} onAddingChange={setIsAdding} />
      ) : segment === 'schedules' ? (
        <RoutinesPanel isAdding={isAdding} onAddingChange={setIsAdding} />
      ) : (
        <OnItPanel isAdding={isAdding} onAddingChange={setIsAdding} />
      )}
    </View>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: Colors.groupedBackground,
    },
    top: {
      paddingHorizontal: ScreenMargin,
      paddingBottom: 12,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingTop: 2,
      paddingBottom: 12,
      paddingLeft: 4,
    },
    title: {
      flex: 1,
    },
    // The track's default fill is drawn for white surfaces; on the grouped gray it needs the
    // stronger fill to read as a control.
    segments: {
      backgroundColor: Colors.fill,
    },
  })
);
