/**
 * Under a reply that logged a workout: the day as it was stored, so a misheard number is
 * seen at once. Tapping it opens that day in the logger to change it.
 */

import { useRouter } from 'expo-router';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText, Card } from '@/components/ui';
import { makeStyles } from '@/context/ThemeContext';
import type { WorkoutNote } from '@/lib/api/types';
import { dayLabel } from '@/lib/gym';

export function WorkoutCard({ note }: { note: WorkoutNote }) {
  const styles = useStyles();
  const router = useRouter();
  return (
    <Card
      onPress={() => router.push({ pathname: '/workout/log', params: { date: note.on } })}
      accessibilityLabel={`${note.title}, ${dayLabel(note.on)}. Tap to change it`}
      style={styles.card}>
      <AppText variant="footnote" weight="600" color="secondary">
        {note.title} · {dayLabel(note.on)}
      </AppText>
      <View style={styles.lines}>
        {note.exercises.map((exercise) => (
          <View key={exercise.name} style={styles.line}>
            <AppText variant="subheadline" weight="600" style={styles.name} numberOfLines={1}>
              {exercise.name}
            </AppText>
            <AppText variant="subheadline" color="secondary" style={styles.summary}>
              {exercise.summary}
            </AppText>
          </View>
        ))}
      </View>
      {note.records?.map((record) => (
        <AppText key={record} variant="footnote" weight="600" color="success">
          New best · {record}
        </AppText>
      ))}
      {note.next ? (
        <AppText variant="footnote" color="secondary">
          Next · {note.next}
        </AppText>
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    card: {
      backgroundColor: Colors.chatCard,
      gap: 6,
    },
    lines: {
      gap: 4,
    },
    line: {
      flexDirection: 'row',
      gap: 10,
    },
    name: {
      flex: 2,
    },
    summary: {
      flex: 3,
      textAlign: 'right',
    },
  })
);
