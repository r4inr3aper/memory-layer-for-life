/**
 * Constellation: the user's thinking as a night sky. Each theme is a glow with its name, its
 * thoughts are stars around it, a link is a fine line between two stars, and a shift a dotted
 * line in gold. Tapping a glow picks that theme, and the caption under the sky names it.
 *
 * Where everything sits comes from `layoutConstellation`, the same every time for the same
 * map, so the sky never jumps between visits.
 */

import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Line, Text as SvgText } from 'react-native-svg';
import { Tile } from '@/constants/colors';
import { DisplayFont } from '@/constants/theme';
import { useTiles } from '@/context/ThemeContext';
import type { MindMap } from '@/lib/api/types';
import { layoutConstellation, themeColor } from '@/lib/mind';

const DEFAULT_HEIGHT = 250;
const FIELD = 46;
const LABEL_SIZE = 12;
// Average glyph width of the label font, to keep a name inside the sky.
const LABEL_CHAR = 6.6;

function field(width: number, height: number) {
  return Array.from({ length: FIELD }, (_, index) => {
    const a = Math.sin(index * 12.9898) * 43758.5453;
    const b = Math.sin(index * 78.233) * 12345.6789;
    return {
      x: (a - Math.floor(a)) * width,
      y: (b - Math.floor(b)) * height,
      r: index % 7 === 0 ? 1.4 : 0.8,
    };
  });
}

export function Constellation({
  map,
  width,
  height = DEFAULT_HEIGHT,
  selected,
  onSelect,
}: {
  map: MindMap;
  width: number;
  height?: number;
  /** The theme drawn brighter, or -1 for none. */
  selected: number;
  /** Without it the sky is a picture: nothing in it can be tapped. */
  onSelect?: (theme: number) => void;
}) {
  const tiles = useTiles();
  const layout = useMemo(() => layoutConstellation(map, width, height), [map, width, height]);
  const sky = useMemo(() => field(width, height), [width, height]);
  const ink = tiles.ink.on;

  return (
    <View style={{ height }} accessibilityRole="image" accessibilityLabel={describe(map)}>
      <Svg width={width} height={height}>
        {sky.map((dot, index) => (
          <Circle key={`sky-${index}`} cx={dot.x} cy={dot.y} r={dot.r} fill={ink} opacity={0.22} />
        ))}

        {layout.centers.map((center) => {
          const surface = Tile[themeColor(center.theme)].surface;
          const isSelected = center.theme === selected;
          return (
            <G key={`glow-${center.theme}`} onPress={onSelect ? () => onSelect(center.theme) : undefined}>
              <Circle cx={center.x} cy={center.y} r={isSelected ? 50 : 42} fill={surface} opacity={isSelected ? 0.34 : 0.2} />
              <Circle cx={center.x} cy={center.y} r={isSelected ? 26 : 22} fill={surface} opacity={isSelected ? 0.4 : 0.26} />
            </G>
          );
        })}

        {layout.lines.map((line, index) => (
          <Line
            key={`line-${index}`}
            x1={line.from.x}
            y1={line.from.y}
            x2={line.to.x}
            y2={line.to.y}
            stroke={line.kind === 'shift' ? Tile.marigold.surface : ink}
            strokeWidth={line.kind === 'shift' ? 2 : 1.2}
            strokeDasharray={line.kind === 'shift' ? '2 5' : undefined}
            strokeLinecap="round"
            opacity={line.kind === 'shift' ? 0.95 : 0.55}
          />
        ))}

        {layout.stars.map((star) => {
          const fill = star.theme === null ? ink : Tile[themeColor(star.theme)].surface;
          return (
            <G key={`star-${star.id}`}>
              <Circle cx={star.x} cy={star.y} r={7} fill={fill} opacity={0.25} />
              <Circle cx={star.x} cy={star.y} r={3.6} fill={fill} stroke={ink} strokeWidth={1} />
            </G>
          );
        })}

        {layout.centers.map((center) => {
          const name = map.themes[center.theme].name;
          const half = (name.length * LABEL_CHAR) / 2 + 6;
          const x = Math.min(Math.max(center.x, half), width - half);
          const above = center.y > height / 2;
          const y = above ? center.y - 40 : center.y + 48;
          return (
            <SvgText
              key={`label-${center.theme}`}
              x={x}
              y={Math.min(Math.max(y, 16), height - 8)}
              fill={ink}
              fontSize={LABEL_SIZE}
              fontFamily={DisplayFont.bold}
              textAnchor="middle"
              opacity={center.theme === selected ? 1 : 0.78}
              onPress={onSelect ? () => onSelect(center.theme) : undefined}>
              {name}
            </SvgText>
          );
        })}
      </Svg>
    </View>
  );
}

function describe(map: MindMap): string {
  const themes = map.themes.map((theme) => theme.name).join(', ');
  return themes ? `A map of your thinking: ${themes}.` : 'A map of your thinking.';
}

