/**
 * Tile: one object on the Today and Moves screens. A flat, saturated surface with big type.
 *
 * Its colour comes with the text colour that reads on it, handed down through context, so
 * nothing inside a tile picks a colour of its own. Tiles have no borders and no shadows.
 * A tile with `onPress` scales under the finger, like every card in the app.
 */

import React, { createContext, useContext } from 'react';
import { type StyleProp, StyleSheet, type TextStyle, View, type ViewStyle } from 'react-native';
import { AppText } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import { isDarkInk, Tile as Tiles, TileWash, type TileColor } from '@/constants/colors';
import { useTiles } from '@/context/ThemeContext';
import { type PatternName, TilePattern } from './TilePattern';
import { continuous, type DisplayVariant } from '@/constants/theme';
import type { TileSize } from '@/lib/todayBoard';
import { track } from '@/lib/analytics';

const INK = createContext<string>(Tiles.paper.on);

export const TILE_RADIUS = 24;
const TILE_PADDING = 14;
const HEIGHTS: Record<TileSize, number> = {
  calm: 340,
  hero: 176,
  wide: 112,
  square: 164,
  small: 78,
};

export interface TileProps {
  color: TileColor;
  size: TileSize;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: { checked?: boolean };
  /** What analytics calls a tap on this tile. Without it, taps on it are not recorded. */
  analyticsId?: string;
  /** A quiet texture behind the words, in a wash of the tile's ink (`TilePattern`). */
  pattern?: PatternName;
  /** Keeps a scattered pattern in place; defaults to the pattern's name. */
  patternSeed?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function Tile({
  color,
  size,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
  analyticsId,
  pattern,
  patternSeed,
  children,
  style,
}: TileProps) {
  const theme = useTiles()[color];
  const surface = [
    styles.tile,
    continuous,
    { backgroundColor: theme.surface, minHeight: HEIGHTS[size] },
    style,
  ];
  const content = (
    <INK.Provider value={theme.on}>
      {pattern ? <TilePattern name={pattern} ink={theme.on} seed={patternSeed} /> : null}
      {children}
    </INK.Provider>
  );
  if (!onPress) {
    return <View style={surface}>{content}</View>;
  }
  return (
    <PressableScale
      onPress={() => {
        if (analyticsId) track('tap', { kind: 'tile', label: analyticsId });
        onPress();
      }}
      pressedScale={0.98}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={accessibilityState}
      containerStyle={styles.pressable}
      style={surface}>
      {content}
    </PressableScale>
  );
}

/** The small line at the top of a tile. */
export function TileKicker({ children }: { children: React.ReactNode }) {
  const ink = useContext(INK);
  return (
    <AppText variant="caption1" weight="600" color={ink} style={styles.kicker} numberOfLines={1}>
      {children}
    </AppText>
  );
}

export function TileDisplay({
  variant = 'title',
  children,
  numberOfLines,
  style,
}: {
  variant?: DisplayVariant;
  children: React.ReactNode;
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
}) {
  const ink = useContext(INK);
  return (
    <AppText display={variant} color={ink} numberOfLines={numberOfLines} style={style}>
      {children}
    </AppText>
  );
}

export function TileBody({
  children,
  numberOfLines,
}: {
  children: React.ReactNode;
  numberOfLines?: number;
}) {
  const ink = useContext(INK);
  return (
    <AppText variant="footnote" color={ink} numberOfLines={numberOfLines}>
      {children}
    </AppText>
  );
}

/** A small action inside a tile. 44 pt to the finger, whatever it looks like. */
export function TileChip({
  title,
  onPress,
  solid = false,
  disabled = false,
  accessibilityLabel,
  analyticsId,
}: {
  title: string;
  onPress: () => void;
  solid?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  /** What analytics calls this chip, when its title could hold someone's own words. */
  analyticsId?: string;
}) {
  const ink = useContext(INK);
  const wash = isDarkInk(ink) ? TileWash.onLight : TileWash.onDark;
  return (
    <PressableScale
      onPress={() => {
        track('tap', { kind: 'chip', label: analyticsId ?? title });
        onPress();
      }}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      style={[styles.chip, continuous, { backgroundColor: solid ? ink : wash }]}>
      <AppText
        variant="footnote"
        weight="600"
        color={solid ? (isDarkInk(ink) ? Tiles.paper.surface : Tiles.ink.surface) : ink}>
        {title}
      </AppText>
    </PressableScale>
  );
}

export function TileChips({ children }: { children: React.ReactNode }) {
  return <View style={styles.chips}>{children}</View>;
}

export function useTileInk() {
  return useContext(INK);
}

const styles = StyleSheet.create({
  pressable: {
    flex: 1,
  },
  tile: {
    flex: 1,
    borderRadius: TILE_RADIUS,
    padding: TILE_PADDING,
    gap: 2,
    overflow: 'hidden',
  },
  kicker: {
    opacity: 0.82,
    marginBottom: 2,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  chip: {
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    justifyContent: 'center',
  },
});
