/**
 * MoodPicker: "right now, I..." A tap gives one small thing to do; another tap, the next one.
 * It never asks a model and it never ends in a list: a person who is bored wants one good
 * suggestion, not a menu. Surprise me draws from all of them.
 */

import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Tile, TileBody, TileChip, TileChips, TileDisplay, TileKicker } from '@/components/today/Tile';
import { AppText } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import { Tile as Tiles, type TileColor } from '@/constants/colors';
import { continuous, ScreenMargin } from '@/constants/theme';
import { usePagerLock } from '@/context/PagerLock';
import type { MoodPicks, Move, MoveMood } from '@/lib/api/types';
import { haptic } from '@/lib/haptics';

type Choice = MoveMood | 'surprise';

const COLORS: Record<Choice, TileColor> = {
  bored: 'marigold',
  five_minutes: 'sky',
  unwind: 'lilac',
  curious: 'mint',
  surprise: 'rani',
};
const SURPRISE_LABEL = 'Surprise me';

export function MoodPicker({ moods, onPlay }: { moods: MoodPicks[]; onPlay: (move: Move) => void }) {
  const [open, setOpen] = useState<Choice | null>(null);
  const [turn, setTurn] = useState(0);
  const pagerLock = usePagerLock();
  const everything = useMemo(() => {
    const seen = new Set<string>();
    return moods.flatMap((item) => item.moves).filter((move) => !seen.has(move.id) && !!seen.add(move.id));
  }, [moods]);
  const picks = open === 'surprise' ? everything : moods.find((item) => item.mood === open)?.moves ?? [];
  const pick = picks.length ? picks[turn % picks.length] : undefined;
  const label = open === 'surprise' ? SURPRISE_LABEL : moods.find((item) => item.mood === open)?.label;

  const choose = (choice: Choice) => {
    haptic.selection();
    setTurn((current) => {
      if (open === choice) return current + 1;
      // Somewhere different each time, so Surprise me does not always start the same.
      return choice === 'surprise' ? Math.floor(Math.random() * Math.max(1, everything.length)) : 0;
    });
    setOpen(choice);
  };

  const chips: { id: Choice; label: string }[] = [
    { id: 'surprise', label: SURPRISE_LABEL },
    ...moods.map((item) => ({ id: item.mood, label: item.label })),
  ];

  return (
    <View style={styles.container}>
      <View {...pagerLock}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {chips.map((item) => (
            <PressableScale
              key={item.id}
              onPress={() => choose(item.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: open === item.id }}
              style={[styles.mood, continuous, { backgroundColor: Tiles[COLORS[item.id]].surface }]}>
              <AppText variant="subheadline" weight="600" color={Tiles[COLORS[item.id]].on}>
                {item.label}
              </AppText>
            </PressableScale>
          ))}
        </ScrollView>
      </View>
      {pick && open ? (
        <View style={styles.pick}>
          <Tile color={COLORS[open]} size="wide" pattern="plus" patternSeed={pick.id}>
            <TileKicker>{label ?? ''}</TileKicker>
            <TileDisplay variant="title">{pick.title}</TileDisplay>
            <TileBody>{pick.detail}</TileBody>
            <TileChips>
              <TileChip solid title={pick.play_label} analyticsId="today.mood_play" onPress={() => onPlay(pick)} />
              <TileChip title="Another" analyticsId="today.mood_another" onPress={() => choose(open)} />
            </TileChips>
          </Tile>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
    marginTop: 12,
  },
  row: {
    gap: 8,
    paddingHorizontal: ScreenMargin,
  },
  mood: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    justifyContent: 'center',
  },
  pick: {
    marginHorizontal: ScreenMargin - 4,
  },
});
