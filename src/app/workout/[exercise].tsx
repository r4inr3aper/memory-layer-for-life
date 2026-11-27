/**
 * One lift over time ('/workout/[exercise]'): what to aim for next, the line, its best, and
 * every session behind the line.
 */

import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProgressChart } from '@/components/gym/ProgressChart';
import {
  AppText,
  Button,
  Card,
  EmptyState,
  LargeTitle,
  ListRow,
  ListSection,
  ScreenHeader,
  useScrollY,
} from '@/components/ui';
import { BodyWeightIcon } from '@hugeicons/core-free-icons';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles } from '@/context/ThemeContext';
import { useScreenReady } from '@/hooks/useScreenReady';
import { getErrorMessage } from '@/lib/api/client';
import { getGymExercise } from '@/lib/api/gym';
import type { GymMeasure } from '@/lib/api/types';
import { dayLabel, placeLabel } from '@/lib/gym';
import { openChatWithPrefill } from '@/lib/navigation';
import { queryKeys } from '@/lib/query';

const UNITS: Record<GymMeasure, string> = {
  weight: 'Estimated one-rep max, kg',
  body: 'Best set, reps',
  time: 'Longest hold, seconds',
  cardio: 'Minutes',
};

export default function ExerciseScreen() {
  const styles = useStyles();
  const { exercise } = useLocalSearchParams<{ exercise: string }>();
  const key = String(exercise ?? '');
  const { scrollY, onScroll } = useScrollY();
  const query = useQuery({
    queryKey: queryKeys.gymExercise(key),
    queryFn: ({ signal }) => getGymExercise(key, signal),
    enabled: key.length > 0,
  });
  useScreenReady('gym_exercise', query.data !== undefined, !query.isFetchedAfterMount);
  const detail = query.data;
  const lift = detail?.lift;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title={lift?.name ?? 'Exercise'} scrollY={scrollY} fallbackHref="/(tabs)/gym" />
      {!detail || !lift ? (
        query.isError ? (
          <EmptyState
            icon={BodyWeightIcon}
            title="Couldn't load this lift"
            message={getErrorMessage(query.error, 'Try again in a moment.')}
          />
        ) : null
      ) : (
        <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <LargeTitle title={lift.name} />

          {lift.next ? (
            <View style={styles.margin}>
              <Card style={styles.target}>
                <AppText variant="footnote" weight="600" color="secondary">
                  Next time
                </AppText>
                <AppText variant="title2">{lift.next.text}</AppText>
                <AppText variant="subheadline" color="secondary">
                  {lift.next.why}
                </AppText>
              </Card>
            </View>
          ) : null}

          <View style={styles.margin}>
            <Card style={styles.chart}>
              <ProgressChart points={lift.points} unit={UNITS[lift.measure]} />
            </Card>
          </View>

          <ListSection>
            <ListRow title="Best set" subtitle={dayLabel(lift.best_day)} value={lift.best_label} />
            {lift.estimated_max_kg !== null ? (
              <ListRow title="Estimated max" value={`${lift.estimated_max_kg} kg`} />
            ) : null}
            <ListRow title="Sessions" value={String(lift.sessions)} />
          </ListSection>

          <View style={styles.margin}>
            <Button
              title={`Ask Zoop about ${lift.name.toLowerCase()}`}
              variant="tinted"
              size="medium"
              block
              analyticsId="gym.ask_exercise"
              onPress={() => openChatWithPrefill(`How is my ${lift.name.toLowerCase()} going? What should I do next?`)}
            />
          </View>

          <ListSection header="History" style={styles.history}>
            {detail.history.map((entry) => (
              <ListRow
                key={entry.on}
                title={dayLabel(entry.on)}
                subtitle={entry.summary}
                value={placeLabel(lift.points.find((point) => point.day === entry.on)?.order)}
              />
            ))}
          </ListSection>
        </Animated.ScrollView>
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
    target: {
      gap: 2,
      marginBottom: 10,
    },
    chart: {
      marginBottom: 8,
    },
    history: {
      marginTop: 16,
    },
  })
);
