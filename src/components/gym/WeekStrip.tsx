/** The seven days of this week on the Gym tile: a filled day was trained, today is ringed. */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { Tile, TileWash } from '@/constants/colors';
import type { GymWeek } from '@/lib/api/types';
import { weekdayLetter } from '@/lib/gym';

const SIZE = 30;
const INK = Tile.chilli.on;
const SURFACE = Tile.chilli.surface;

export function WeekStrip({ days }: { days: GymWeek['days'] }) {
  return (
    <View style={styles.row}>
      {days.map((day) => (
        <View
          key={day.day}
          accessible
          accessibilityLabel={`${day.day}${day.trained ? ', trained' : ''}${day.is_today ? ', today' : ''}`}
          style={[styles.day, day.trained ? styles.trained : styles.idle, day.is_today && styles.today]}>
          <AppText variant="caption1" weight="700" color={day.trained ? SURFACE : INK}>
            {weekdayLetter(day.day)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 10,
  },
  day: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trained: {
    backgroundColor: INK,
  },
  idle: {
    backgroundColor: TileWash.onLight,
  },
  today: {
    borderWidth: 2,
    borderColor: INK,
  },
});
