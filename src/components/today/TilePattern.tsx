/**
 * TilePattern: a quiet texture behind a tile's words, in a wash of the tile's own ink, so a
 * wall of flat colour reads as made, not merely filled. Each pattern is a handful of shapes:
 * repeating ones (dots, grid, stripes, plus signs, zigzags, waves) tile across the whole
 * surface through an SVG pattern; motifs (rings, a sunburst, blobs, confetti, stars) sit in a
 * corner, out from under the text. Nothing in it can be touched or read aloud.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, Path, Pattern, Polygon, Rect } from 'react-native-svg';
import { isDarkInk, TileWash } from '@/constants/colors';

export type PatternName =
  | 'dots'
  | 'grid'
  | 'stripes'
  | 'plus'
  | 'zigzag'
  | 'waves'
  | 'rings'
  | 'sunburst'
  | 'blobs'
  | 'confetti'
  | 'stars';

const CORNER = 180;

/** A number from a string, the same every time: confetti does not move between visits. */
function seeded(key: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    state ^= key.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) >>> 0;
    state = Math.imul(state ^ (state >>> 13), 3266489909) >>> 0;
    return ((state ^ (state >>> 16)) >>> 0) / 4294967295;
  };
}

function star(cx: number, cy: number, outer: number, inner: number, points = 4): string {
  return Array.from({ length: points * 2 }, (_, index) => {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = (Math.PI * index) / points;
    return `${cx + radius * Math.sin(angle)},${cy - radius * Math.cos(angle)}`;
  }).join(' ');
}

function Repeating({ name, color, id }: { name: PatternName; color: string; id: string }) {
  const size = name === 'dots' ? 14 : name === 'plus' ? 22 : name === 'zigzag' ? 20 : name === 'waves' ? 28 : 18;
  return (
    <Svg width="100%" height="100%">
      <Defs>
        <Pattern id={id} patternUnits="userSpaceOnUse" width={size} height={size}>
          {name === 'dots' ? <Circle cx={size / 2} cy={size / 2} r={1.6} fill={color} /> : null}
          {name === 'grid' ? (
            <Path d={`M ${size} 0 L 0 0 0 ${size}`} stroke={color} strokeWidth={1} fill="none" />
          ) : null}
          {name === 'stripes' ? (
            <Line x1={0} y1={size} x2={size} y2={0} stroke={color} strokeWidth={3} />
          ) : null}
          {name === 'plus' ? (
            <Path
              d={`M ${size / 2} ${size / 2 - 4} V ${size / 2 + 4} M ${size / 2 - 4} ${size / 2} H ${size / 2 + 4}`}
              stroke={color}
              strokeWidth={1.6}
              strokeLinecap="round"
            />
          ) : null}
          {name === 'zigzag' ? (
            <Path
              d={`M 0 ${size * 0.7} L ${size / 2} ${size * 0.3} L ${size} ${size * 0.7}`}
              stroke={color}
              strokeWidth={1.6}
              fill="none"
              strokeLinejoin="round"
            />
          ) : null}
          {name === 'waves' ? (
            <Path
              d={`M 0 ${size / 2} Q ${size / 4} ${size / 2 - 6} ${size / 2} ${size / 2} T ${size} ${size / 2}`}
              stroke={color}
              strokeWidth={1.6}
              fill="none"
            />
          ) : null}
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

function Motif({ name, color, seed }: { name: PatternName; color: string; seed: string }) {
  const random = seeded(seed);
  return (
    <View style={styles.corner} pointerEvents="none">
      <Svg width={CORNER} height={CORNER} viewBox="0 0 180 180">
        {name === 'rings' ? (
          <G>
            {[30, 56, 82, 108].map((radius) => (
              <Circle key={radius} cx={150} cy={150} r={radius} stroke={color} strokeWidth={6} fill="none" />
            ))}
          </G>
        ) : null}
        {name === 'sunburst' ? (
          <G>
            {Array.from({ length: 14 }, (_, index) => {
              const angle = Math.PI + (index * Math.PI) / 2 / 13;
              return (
                <Line
                  key={index}
                  x1={170}
                  y1={170}
                  x2={170 + 170 * Math.cos(angle)}
                  y2={170 + 170 * Math.sin(angle)}
                  stroke={color}
                  strokeWidth={5}
                  strokeLinecap="round"
                />
              );
            })}
            <Circle cx={170} cy={170} r={34} fill={color} />
          </G>
        ) : null}
        {name === 'blobs' ? (
          <G>
            <Circle cx={140} cy={130} r={58} fill={color} />
            <Circle cx={74} cy={160} r={34} fill={color} />
            <Circle cx={160} cy={58} r={22} fill={color} />
          </G>
        ) : null}
        {name === 'confetti' ? (
          <G>
            {Array.from({ length: 16 }, (_, index) => {
              const x = 20 + random() * 150;
              const y = 20 + random() * 150;
              const turn = random() * 180;
              const kind = index % 3;
              return kind === 0 ? (
                <Circle key={index} cx={x} cy={y} r={4 + random() * 3} fill={color} />
              ) : kind === 1 ? (
                <Rect key={index} x={x} y={y} width={12} height={5} rx={2.5} fill={color} transform={`rotate(${turn} ${x} ${y})`} />
              ) : (
                <Polygon key={index} points={`${x},${y - 6} ${x + 6},${y + 5} ${x - 6},${y + 5}`} fill={color} transform={`rotate(${turn} ${x} ${y})`} />
              );
            })}
          </G>
        ) : null}
        {name === 'stars' ? (
          <G>
            {Array.from({ length: 7 }, (_, index) => {
              const x = 30 + random() * 140;
              const y = 20 + random() * 150;
              const size = index === 0 ? 22 : 6 + random() * 10;
              return <Polygon key={index} points={star(x, y, size, size * 0.3)} fill={color} />;
            })}
          </G>
        ) : null}
      </Svg>
    </View>
  );
}

const REPEATING: ReadonlySet<PatternName> = new Set(['dots', 'grid', 'stripes', 'plus', 'zigzag', 'waves']);

/**
 * A texture for the tile it sits in. `seed` keeps scattered shapes in place and gives each
 * pattern definition its own id.
 */
export function TilePattern({
  name,
  ink,
  seed = name,
}: {
  name: PatternName;
  /** The tile's text colour: the texture is a wash of it. */
  ink: string;
  seed?: string;
}) {
  const wash = isDarkInk(ink) ? TileWash.onLight : TileWash.onDark;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {REPEATING.has(name) ? (
        <View style={styles.faint}>
          <Repeating name={name} color={wash} id={`pattern-${seed.replace(/[^a-z0-9]/gi, '')}`} />
        </View>
      ) : (
        <Motif name={name} color={wash} seed={seed} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // The repeating ones cover the whole tile, so they sit back further than a corner motif.
  faint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.55,
  },
  corner: {
    position: 'absolute',
    right: -14,
    bottom: -14,
  },
});
