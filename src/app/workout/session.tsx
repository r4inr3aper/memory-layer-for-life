/**
 * One day's training ('/workout/session'): what was trained, every exercise and set, and
 * what it added up to. Edit opens the same day in the logger.
 */

import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AREA_TITLES, AreaIcon } from '@/components/gym/AreaIcon';
import { AppText, Button, Card, EmptyState, ListRow, ListSection, ScreenHeader } from '@/components/ui';
import { BodyWeightIcon } from '@hugeicons/core-free-icons';
import { Radius, ScreenMargin } from '@/constants/theme';
import { makeStyles } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useScreenReady } from '@/hooks/useScreenReady';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { deleteGymDay, getGymDay } from '@/lib/api/gym';
import { clearDraft, dayLabel, shortDay } from '@/lib/gym';
import { isoDate } from '@/lib/life';
import { confirmAsync } from '@/lib/dialogs';
import { haptic } from '@/lib/haptics';
import { queryClient, queryKeys } from '@/lib/query';

const FEELS: Record<string, string> = { strong: 'Felt strong', okay: 'Felt okay', rough: 'Felt rough' };

export default function WorkoutSessionScreen() {
  const styles = useStyles();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();
  const on = params.date ?? isoDate(new Date());
  const query = useQuery({
    queryKey: queryKeys.gymDay(on),
    queryFn: ({ signal }) => getGymDay(on, signal),
    staleTime: 0,
  });
  const day = query.data;
  useScreenReady('gym_session', day !== undefined, !query.isFetchedAfterMount);

  const edit = () => router.push({ pathname: '/workout/log', params: { date: on } });

  const removeWorkout = async () => {
    const confirmed = await confirmAsync({
      title: 'Delete this workout?',
      message: "Every set from this day goes, and your lifts' history with it.",
      confirmText: 'Delete',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await deleteGymDay(on);
      clearDraft();
      queryClient.removeQueries({ queryKey: queryKeys.gymDay(on) });
      track('gym_deleted', {});
      haptic.success();
      showToast('Workout deleted');
      router.back();
    } catch (error) {
      haptic.error();
      showToast(getErrorMessage(error, "Couldn't delete that workout"), 3500);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader
        title={dayLabel(on)}
        fallbackHref="/(tabs)/gym"
        right={<Button title="Edit" size="small" variant="gray" analyticsId="gym.edit_session" onPress={edit} />}
      />
      {!day ? (
        query.isError ? (
          <EmptyState icon={BodyWeightIcon} title="Couldn't load this session" message={getErrorMessage(query.error, 'Try again in a moment.')} />
        ) : null
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.margin}>
            <AppText variant="largeTitle">{day.title ?? 'Rest day'}</AppText>
            <AppText variant="subheadline" color="secondary">
              {shortDay(on)}
              {day.feel ? ` · ${FEELS[day.feel]}` : ''}
            </AppText>

            <View style={styles.areas}>
              {day.areas.map((area) => (
                <View key={area} style={[styles.chip]}>
                  <AreaIcon area={area} size={24} />
                  <AppText variant="footnote" weight="600">
                    {AREA_TITLES[area] ?? area}
                  </AppText>
                </View>
              ))}
            </View>

            <Card style={styles.stats}>
              <Stat value={String(day.exercises.length)} label={day.exercises.length === 1 ? 'exercise' : 'exercises'} />
              <Stat value={String(day.set_count)} label={day.set_count === 1 ? 'set' : 'sets'} />
              <Stat value={day.volume_kg.toLocaleString()} label="kg lifted" />
            </Card>
          </View>

          {day.records.length > 0 ? (
            <ListSection header="New bests">
              {day.records.map((record) => (
                <ListRow key={record.key} title={record.name} value={record.label} />
              ))}
            </ListSection>
          ) : null}

          <ListSection header="Exercises">
            {day.exercises.map((exercise, index) => (
              <ListRow
                key={exercise.key}
                title={`${index + 1}. ${exercise.name}`}
                subtitle={exercise.summary}
                subtitleLines={3}
                leading={<AreaIcon area={exercise.area} />}
                onPress={() => router.push({ pathname: '/workout/[exercise]', params: { exercise: exercise.key } })}
              />
            ))}
          </ListSection>

          {day.note ? (
            <ListSection header="Note">
              <ListRow title={day.note} numberOfLines={6} />
            </ListSection>
          ) : null}

          {day.exercises.length > 0 ? (
            <ListSection>
              <ListRow title="Delete this workout" action destructive onPress={() => void removeWorkout()} />
            </ListSection>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <AppText variant="title2" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
      <AppText variant="caption1" color="secondary">
        {label}
      </AppText>
    </View>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: Colors.groupedBackground,
    },
    content: {
      paddingTop: 4,
      paddingBottom: 40,
    },
    margin: {
      marginHorizontal: ScreenMargin,
    },
    areas: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 12,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingLeft: 4,
      paddingRight: 12,
      height: 32,
      borderRadius: Radius.pill,
      backgroundColor: Colors.secondaryGroupedBackground,
    },
    stats: {
      flexDirection: 'row',
      marginTop: 12,
      marginBottom: 10,
    },
    stat: {
      flex: 1,
      alignItems: 'center',
    },
  })
);
