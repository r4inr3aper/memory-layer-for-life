/**
 * BentoGrid: lays the board's tiles into rows (`packRows`). The first time the day's board is
 * seen, the tiles are dealt in one after another; after that it simply appears, because
 * nobody wants to wait for a screen they open ten times a day.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Motion, ScreenMargin } from '@/constants/theme';
import { type BoardRow, type BoardTile, packRows } from '@/lib/todayBoard';

const GAP = 8;
const DEAL_STEP_MS = 40;
const DEAL_MS = 320;
const MAX_DEALT = 14;

// Built once: a layout-animation builder must not be created during render.
const DEALT = Array.from({ length: MAX_DEALT }, (_, index) =>
  FadeInDown.duration(DEAL_MS).delay(index * DEAL_STEP_MS).easing(Motion.easeOut)
);

export function BentoGrid({
  tiles,
  renderTile,
  deal,
}: {
  tiles: BoardTile[];
  renderTile: (tile: BoardTile) => React.ReactNode;
  deal: boolean;
}) {
  return (
    <View style={styles.grid}>
      {packRows(tiles).map((row, index) => (
        <Animated.View
          key={rowKey(row)}
          entering={deal ? DEALT[Math.min(index, MAX_DEALT - 1)] : undefined}
          style={styles.row}>
          {renderRow(row, renderTile)}
        </Animated.View>
      ))}
    </View>
  );
}

function rowKey(row: BoardRow): string {
  if (row.type === 'one') return row.tile.key;
  if (row.type === 'pair') return `${row.left.key}+${row.right.key}`;
  return `${row.square.key}+${row.top.key}+${row.bottom.key}`;
}

function renderRow(row: BoardRow, renderTile: (tile: BoardTile) => React.ReactNode) {
  if (row.type === 'one') {
    return <View style={styles.cell}>{renderTile(row.tile)}</View>;
  }
  if (row.type === 'pair') {
    return (
      <>
        <View style={styles.cell}>{renderTile(row.left)}</View>
        <View style={styles.cell}>{renderTile(row.right)}</View>
      </>
    );
  }
  return (
    <>
      <View style={styles.cell}>{renderTile(row.square)}</View>
      <View style={[styles.cell, styles.stack]}>
        <View style={styles.cell}>{renderTile(row.top)}</View>
        <View style={styles.cell}>{renderTile(row.bottom)}</View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  grid: {
    paddingHorizontal: ScreenMargin - 4,
    gap: GAP,
  },
  row: {
    flexDirection: 'row',
    gap: GAP,
  },
  cell: {
    flex: 1,
  },
  stack: {
    gap: GAP,
  },
});
