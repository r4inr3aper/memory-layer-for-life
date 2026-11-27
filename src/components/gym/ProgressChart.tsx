/**
 * One lift over time: a single line on a true time axis, so a two-week gap looks like one.
 * Tapping picks the nearest session and names it above the chart; the newest is picked to
 * begin with. Every value is also listed under the chart, in the history.
 */

import React, { useMemo, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { AppText } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import type { GymPoint } from '@/lib/api/types';
import { chartDay, parseDay } from '@/lib/gym';
import { haptic } from '@/lib/haptics';

const HEIGHT = 168;
const TOP = 10;
const BOTTOM = 22;
const LEFT = 34;
const RIGHT = 12;
const GRID_LINES = 3;
// A browser draws SVG text in a serif unless told otherwise; phones use the system font.
const AXIS_FONT = Platform.OS === 'web' ? 'system-ui, sans-serif' : undefined;

export function ProgressChart({ points, unit }: { points: GymPoint[]; unit: string }) {
  const styles = useStyles();
  const Colors = usePalette();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const index = picked !== null && picked < points.length ? picked : points.length - 1;

  const chart = useMemo(() => {
    if (width <= 0 || points.length === 0) return null;
    const values = points.map((point) => point.value);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = Math.max((high - low) * 0.15, high * 0.02, 1);
    const bottom = low - padding;
    const top = high + padding;
    const times = points.map((point) => parseDay(point.day).getTime());
    const first = times[0];
    const span = times[times.length - 1] - first || 1;
    const innerWidth = width - LEFT - RIGHT;
    const innerHeight = HEIGHT - TOP - BOTTOM;
    const x = (time: number) =>
      points.length === 1 ? LEFT + innerWidth / 2 : LEFT + ((time - first) / span) * innerWidth;
    const y = (value: number) => TOP + (1 - (value - bottom) / (top - bottom)) * innerHeight;
    return {
      coords: points.map((point, position) => ({ x: x(times[position]), y: y(point.value) })),
      grid: Array.from({ length: GRID_LINES }, (_, line) => {
        const value = bottom + ((top - bottom) * line) / (GRID_LINES - 1);
        return { value, y: y(value) };
      }),
    };
  }, [points, width]);

  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
  const selected = points[index];

  return (
    <View onLayout={onLayout}>
      {selected ? (
        <View style={styles.caption}>
          <AppText variant="headline">{selected.label}</AppText>
          <AppText variant="footnote" color="secondary">
            {chartDay(selected.day)}
          </AppText>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="image"
        accessibilityLabel={`Progress over ${points.length} sessions. Latest ${points[points.length - 1]?.label ?? ''}.`}
        onPress={(event) => {
          if (!chart) return;
          const touch = event.nativeEvent.locationX;
          let nearest = 0;
          chart.coords.forEach((coord, position) => {
            if (Math.abs(coord.x - touch) < Math.abs(chart.coords[nearest].x - touch)) nearest = position;
          });
          if (nearest !== index) haptic.selection();
          setPicked(nearest);
        }}>
        {chart ? (
          <Svg width={width} height={HEIGHT}>
            {chart.grid.map((line) => (
              <React.Fragment key={line.y}>
                <Line x1={LEFT} x2={width - RIGHT} y1={line.y} y2={line.y} stroke={Colors.separator} strokeWidth={StyleSheet.hairlineWidth} />
                <SvgText x={LEFT - 6} y={line.y + 4} fontSize={11} fontFamily={AXIS_FONT} fill={Colors.tertiaryLabel} textAnchor="end">
                  {Math.round(line.value)}
                </SvgText>
              </React.Fragment>
            ))}
            {chart.coords.length > 1 ? (
              <Path
                d={chart.coords.map((coord, position) => `${position === 0 ? 'M' : 'L'}${coord.x} ${coord.y}`).join(' ')}
                fill="none"
                stroke={Colors.tint}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
            <Line
              x1={chart.coords[index].x}
              x2={chart.coords[index].x}
              y1={TOP}
              y2={HEIGHT - BOTTOM}
              stroke={Colors.separator}
              strokeWidth={1}
            />
            <Circle
              cx={chart.coords[index].x}
              cy={chart.coords[index].y}
              r={5}
              fill={Colors.tint}
              stroke={Colors.secondaryGroupedBackground}
              strokeWidth={2}
            />
            <SvgText x={LEFT} y={HEIGHT - 6} fontSize={11} fontFamily={AXIS_FONT} fill={Colors.tertiaryLabel}>
              {chartDay(points[0].day)}
            </SvgText>
            {points.length > 1 ? (
              <SvgText x={width - RIGHT} y={HEIGHT - 6} fontSize={11} fontFamily={AXIS_FONT} fill={Colors.tertiaryLabel} textAnchor="end">
                {chartDay(points[points.length - 1].day)}
              </SvgText>
            ) : null}
          </Svg>
        ) : (
          <View style={styles.placeholder} />
        )}
      </Pressable>
      <AppText variant="caption1" color="tertiary" style={styles.unit}>
        {unit}
      </AppText>
    </View>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    caption: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    placeholder: {
      height: HEIGHT,
    },
    unit: {
      marginTop: 2,
    },
  })
);
