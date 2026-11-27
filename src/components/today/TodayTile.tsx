/**
 * TodayTile: draws one tile of the board. The rules for what appears are in
 * `src/lib/todayBoard.ts`; this file only says how each kind looks and what it does.
 */

import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { HugeiconsIcon } from '@hugeicons/react-native';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { AppText } from '@/components/ui/AppText';
import { useTiles } from '@/context/ThemeContext';
import type { MemoryItem, Move } from '@/lib/api/types';
import type { BoardTile, Quest } from '@/lib/todayBoard';
import type { PatternName } from './TilePattern';
import {
  Tile,
  TileBody,
  TileChip,
  TileChips,
  TileDisplay,
  TileKicker,
  useTileInk,
} from './Tile';

export interface TodayActions extends Record<string, (...args: never[]) => unknown> {
  openTasks: () => void;
  openOnIt: () => void;
  openQuest: (quest: Quest) => void;
  playMove: (move: Move) => void;
  talkAbout: (memory: MemoryItem) => void;
  openStory: () => void;
  complete: (memory: MemoryItem) => void;
  reopen: (memory: MemoryItem) => void;
  moveTo: (memory: MemoryItem, when: 'tomorrow' | 'next-week') => void;
  drop: (memory: MemoryItem) => void;
}

// Each kind of tile wears its own texture, so a busy day reads as a set of different things.
const PATTERNS: Record<BoardTile['kind'], PatternName> = {
  headline: 'sunburst',
  meeting: 'rings',
  next: 'dots',
  onIt: 'waves',
  spark: 'stars',
  thought: 'blobs',
  moment: 'confetti',
  slipped: 'zigzag',
  tomorrow: 'stars',
  quest: 'dots',
};

const CHECK_SIZE = 22;

function Check({
  memory,
  checked = false,
  busy,
  onPress,
}: {
  memory: MemoryItem;
  checked?: boolean;
  busy: boolean;
  onPress: () => void;
}) {
  const ink = useTileInk();
  const surface = useTiles().paper.surface;
  const filled = checked || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      hitSlop={11}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: filled }}
      accessibilityLabel={`${checked ? 'Bring back' : 'Mark done'}: ${memory.title || memory.content}`}
      style={[styles.check, { borderColor: ink }, filled && { backgroundColor: ink }]}>
      {filled ? <HugeiconsIcon icon={Tick02Icon} size={14} color={surface} strokeWidth={3} /> : null}
    </Pressable>
  );
}

export function TodayTile({
  tile,
  actions,
  busyId,
}: {
  tile: BoardTile;
  actions: TodayActions;
  busyId: string | null;
}) {
  const { color, size } = tile;
  switch (tile.kind) {
    case 'headline':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key} color={color} size={size}>
          <TileKicker>{tile.kicker}</TileKicker>
          <View style={styles.bottom}>
            <TileDisplay variant={size === 'calm' ? 'poster' : 'hero'}>{tile.title}</TileDisplay>
            {tile.body ? <TileBody>{tile.body}</TileBody> : null}
          </View>
        </Tile>
      );
    case 'meeting':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key}
          color={color}
          size={size}
          accessibilityLabel={`${tile.kicker}, ${tile.title}`}>
          <TileKicker>{tile.kicker}</TileKicker>
          <View style={styles.bottom}>
            <TileDisplay variant={size === 'hero' ? 'hero' : 'card'} numberOfLines={2}>
              {tile.title}
            </TileDisplay>
            {tile.note ? <TileBody numberOfLines={2}>{tile.note}</TileBody> : null}
          </View>
        </Tile>
      );
    case 'next':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key} color={color} size={size}>
          <TileKicker>{tile.kicker ?? 'Your list'}</TileKicker>
          <View style={styles.list}>
            {tile.items.map((item) => (
              <View key={item.id} style={styles.todo}>
                <Check
                  memory={item}
                  busy={busyId === item.id}
                  onPress={() => actions.complete(item)}
                />
                <Pressable
                  onPress={actions.openTasks}
                  style={styles.todoText}
                  accessibilityRole="button">
                  <AppText variant="subheadline" numberOfLines={2}>
                    {item.title || item.content}
                  </AppText>
                </Pressable>
              </View>
            ))}
            {tile.done.map((item) => (
              <View key={item.id} style={styles.todo}>
                <Check memory={item} checked busy={false} onPress={() => actions.reopen(item)} />
                <View style={styles.todoText}>
                  <AppText variant="subheadline" numberOfLines={2} color="secondary" style={styles.struck}>
                    {item.title || item.content}
                  </AppText>
                </View>
              </View>
            ))}
          </View>
        </Tile>
      );
    case 'onIt':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key}
          color={color}
          size={size}
          analyticsId={`today.${tile.kind}`}
          onPress={actions.openOnIt}
          accessibilityLabel={`On it: ${tile.count}. ${tile.note}`}>
          <TileKicker>On it</TileKicker>
          <TileDisplay variant="number">{tile.count}</TileDisplay>
          <View style={styles.bottom}>
            <TileBody numberOfLines={2}>{tile.note}</TileBody>
          </View>
        </Tile>
      );
    case 'spark':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key}
          color={color}
          size={size}
          analyticsId={`today.${tile.kind}`}
          onPress={() => actions.playMove(tile.move)}
          accessibilityLabel={`${tile.move.title} ${tile.move.detail}`}
          accessibilityHint="Opens a chat to go further">
          <TileKicker>Today I learned</TileKicker>
          <View style={styles.bottom}>
            <TileDisplay variant="title">{tile.move.title}</TileDisplay>
            <TileBody numberOfLines={2}>{tile.move.detail}</TileBody>
          </View>
        </Tile>
      );
    case 'thought':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key} color={color} size={size}>
          <TileKicker>{tile.kicker}</TileKicker>
          <TileDisplay variant={size === 'wide' ? 'card' : 'title'} numberOfLines={size === 'wide' ? 3 : 4}>
            {tile.memory.title || tile.memory.content}
          </TileDisplay>
          <View style={styles.bottom}>
            <TileChips>
              <TileChip
                solid
                title="Talk it through"
                analyticsId="today.thought"
                onPress={() => actions.talkAbout(tile.memory)}
              />
            </TileChips>
            <TileBody>{tile.ago}</TileBody>
          </View>
        </Tile>
      );
    case 'moment':
      return (
        <Tile
          pattern={PATTERNS[tile.kind]}
          patternSeed={tile.key}
          color={color}
          size={size}
          analyticsId="today.moment"
          onPress={actions.openStory}
          accessibilityLabel={`Your story. ${tile.title}`}>
          <TileKicker>Your story</TileKicker>
          <TileDisplay variant="card" numberOfLines={3}>
            {tile.title}
          </TileDisplay>
          <View style={styles.bottom}>
            <TileBody numberOfLines={2}>{tile.line}</TileBody>
          </View>
        </Tile>
      );
    case 'slipped':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key} color={color} size={size}>
          <TileKicker>{tile.memory.title || tile.memory.content}</TileKicker>
          <TileDisplay variant="title">Where should this go?</TileDisplay>
          <TileChips>
            <TileChip title="Tomorrow" onPress={() => actions.moveTo(tile.memory, 'tomorrow')} />
            <TileChip title="Next week" onPress={() => actions.moveTo(tile.memory, 'next-week')} />
            <TileChip title="Drop it" onPress={() => actions.drop(tile.memory)} />
          </TileChips>
        </Tile>
      );
    case 'tomorrow':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key} color={color} size={size} analyticsId={`today.${tile.kind}`} onPress={actions.openTasks} accessibilityHint="Opens Tasks">
          <TileKicker>Tomorrow starts with</TileKicker>
          <View style={styles.bottom}>
            <TileDisplay variant="title" numberOfLines={3}>
              {tile.title}
            </TileDisplay>
            {tile.due > 0 && !tile.title.endsWith('due') ? (
              <TileBody>{`${tile.due === 1 ? 'One thing' : `${tile.due} things`} due`}</TileBody>
            ) : null}
          </View>
        </Tile>
      );
    case 'quest':
      return (
        <Tile pattern={PATTERNS[tile.kind]} patternSeed={tile.key}
          color={color}
          size={size}
          analyticsId={`today.${tile.kind}`}
          onPress={() => actions.openQuest(tile.quest)}
          accessibilityLabel={tile.quest.title}
          accessibilityState={{ checked: tile.quest.done }}>
          <View style={styles.bottom}>
            <TileDisplay variant="title">{tile.quest.title}</TileDisplay>
            <TileBody>{tile.quest.done ? 'Done' : tile.quest.detail}</TileBody>
          </View>
        </Tile>
      );
  }
}

const styles = StyleSheet.create({
  struck: {
    textDecorationLine: 'line-through',
  },
  bottom: {
    marginTop: 'auto',
    gap: 3,
  },
  list: {
    gap: 2,
  },
  todo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 36,
  },
  todoText: {
    flex: 1,
    paddingVertical: 4,
  },
  check: {
    width: CHECK_SIZE,
    height: CHECK_SIZE,
    borderRadius: CHECK_SIZE / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
