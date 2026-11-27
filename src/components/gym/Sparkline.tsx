/**
 * A lift's recent shape, small enough for a row: one line, its end marked. It shows
 * direction only; the row beside it carries the numbers.
 */

import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { usePalette } from '@/context/ThemeContext';

const PADDING = 4;

export function Sparkline({
  values,
  width = 56,
  height = 24,
}: {
  values: number[];
  width?: number;
  height?: number;
}) {
  const Colors = usePalette();
  if (values.length < 2) return <View style={{ width, height }} />;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const range = high - low || 1;
  const stepX = (width - PADDING * 2) / (values.length - 1);
  const points = values.map((value, index) => ({
    x: PADDING + index * stepX,
    // A line with no change runs through the middle.
    y: high === low ? height / 2 : height - PADDING - ((value - low) / range) * (height - PADDING * 2),
  }));
  const last = points[points.length - 1];
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no">
      <Polyline
        points={points.map((point) => `${point.x},${point.y}`).join(' ')}
        fill="none"
        stroke={Colors.tint}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx={last.x} cy={last.y} r={3} fill={Colors.tint} />
    </Svg>
  );
}
