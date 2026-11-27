/**
 * Sets per week, the last eight. Tapping a week names it; the newest is picked to begin
 * with. A week with nothing in it stays on the axis as a gap, because it happened.
 */

import React, { useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { AppText, Card } from '@/components/ui';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import type { GymOverview } from '@/lib/api/types';
import { chartDay } from '@/lib/gym';
import { haptic } from '@/lib/haptics';

const HEIGHT = 96;
const GAP = 6;
const MIN_BAR = 3;

export function WeeksChart({ weeks }: { weeks: GymOverview['weeks'] }) {
  const styles = useStyles();
  const Colors = usePalette();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState(weeks.length - 1);
  const index = Math.min(picked, weeks.length - 1);
  const selected = weeks[index];
  const most = Math.max(...weeks.map((week) => week.sets), 1);
  const barWidth = width > 0 ? (width - GAP * (weeks.length - 1)) / weeks.length : 0;

  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  return (
    <View style={styles.margin}>
      <AppText variant="footnote" color="secondary" style={styles.header}>
        LAST 8 WEEKS
      </AppText>
      <Card>
        {selected ? (
          <View style={styles.caption}>
            <AppText variant="headline">
              {selected.sets} {selected.sets === 1 ? 'set' : 'sets'}
            </AppText>
            <AppText variant="footnote" color="secondary">
              {index === weeks.length - 1 ? 'This week' : `Week of ${chartDay(selected.start)}`}
              {selected.sessions > 0
                ? ` · ${selected.sessions} ${selected.sessions === 1 ? 'session' : 'sessions'}`
                : ''}
            </AppText>
          </View>
        ) : null}
        <Pressable
          onLayout={onLayout}
          accessibilityRole="image"
          accessibilityLabel={`Sets per week, the last ${weeks.length} weeks. This week ${weeks[weeks.length - 1]?.sets ?? 0}.`}
          onPress={(event) => {
            if (barWidth <= 0) return;
            const next = Math.max(
              0,
              Math.min(weeks.length - 1, Math.floor(event.nativeEvent.locationX / (barWidth + GAP)))
            );
            if (next !== index) haptic.selection();
            setPicked(next);
          }}>
          {width > 0 ? (
            <Svg width={width} height={HEIGHT}>
              {weeks.map((week, position) => {
                const height = week.sets > 0 ? Math.max(MIN_BAR, (week.sets / most) * (HEIGHT - 2)) : 0;
                return (
                  <Rect
                    key={week.start}
                    x={position * (barWidth + GAP)}
                    y={HEIGHT - 1 - height}
                    width={barWidth}
                    height={height}
                    rx={Math.min(4, barWidth / 2)}
                    fill={position === index ? Colors.tint : Colors.tertiaryFill}
                  />
                );
              })}
              <Line x1={0} x2={width} y1={HEIGHT - 0.5} y2={HEIGHT - 0.5} stroke={Colors.separator} strokeWidth={StyleSheet.hairlineWidth} />
            </Svg>
          ) : (
            <View style={styles.placeholder} />
          )}
        </Pressable>
      </Card>
    </View>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    margin: {
      marginHorizontal: ScreenMargin,
      marginTop: 16,
      marginBottom: 10,
    },
    header: {
      marginLeft: 16,
      marginBottom: 6,
    },
    caption: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    placeholder: {
      height: HEIGHT,
    },
  })
);
