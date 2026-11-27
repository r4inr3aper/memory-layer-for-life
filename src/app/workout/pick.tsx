/**
 * Choosing an exercise ('/workout/pick'). A screen of its own, not a sheet: the search box
 * stays at the top and the list ends above the keyboard, so nothing is pushed off screen.
 * Search first, then what the user already trains, then everything by part of the body.
 */

import { Cancel01Icon, Search01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react-native';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AREA_TITLES, AreaIcon } from '@/components/gym/AreaIcon';
import { AppText, ScreenHeader } from '@/components/ui';
import { Radius, ScreenMargin, Typography, continuous } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { useKeyboardInset } from '@/hooks/useKeyboardInset';
import { getGymDay, identifyExercise } from '@/lib/api/gym';
import type { GymMeasure } from '@/lib/api/types';
import { finishExercisePick } from '@/lib/gym';
import { haptic } from '@/lib/haptics';
import { isoDate } from '@/lib/life';
import { queryKeys } from '@/lib/query';

const AREA_ORDER = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'cardio'];
const LIST_END = 24;

type Row =
  | { type: 'heading'; key: string; title: string }
  | { type: 'add'; key: string; name: string }
  | {
      type: 'exercise';
      key: string;
      id: string;
      name: string;
      measure: GymMeasure;
      area: string;
      detail?: string;
    };

export default function PickExerciseScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string; taken?: string }>();
  const on = params.date ?? isoDate(new Date());
  const taken = useMemo(() => new Set((params.taken ?? '').split('|').filter(Boolean)), [params.taken]);
  const day = useQuery({
    queryKey: queryKeys.gymDay(on),
    queryFn: ({ signal }) => getGymDay(on, signal),
  }).data;
  const [query, setQuery] = useState('');
  const identifying = useRef(false);
  const keyboard = useKeyboardInset();
  const needle = query.trim().toLowerCase();

  const rows = useMemo<Row[]>(() => {
    const known = (day?.known ?? []).filter((lift) => !taken.has(lift.key));
    const knownKeys = new Set((day?.known ?? []).map((lift) => lift.key));
    const catalog = (day?.catalog ?? []).filter((item) => !taken.has(item.key) && !knownKeys.has(item.key));
    const matches = (name: string) => !needle || name.toLowerCase().includes(needle);
    const out: Row[] = [];
    const exact = [...known, ...catalog].some((item) => item.name.toLowerCase() === needle);
    if (needle && !exact) out.push({ type: 'add', key: 'add', name: query.trim() });
    const mine = known.filter((lift) => matches(lift.name));
    if (mine.length) {
      out.push({ type: 'heading', key: 'yours', title: 'Yours' });
      for (const lift of mine) {
        out.push({
          type: 'exercise',
          key: `known-${lift.key}`,
          id: lift.key,
          name: lift.name,
          measure: lift.measure,
          area: lift.area,
          detail: lift.last_summary,
        });
      }
    }
    for (const area of AREA_ORDER) {
      const items = catalog.filter((item) => item.area === area && matches(item.name));
      if (!items.length) continue;
      out.push({ type: 'heading', key: area, title: AREA_TITLES[area] });
      for (const item of items) {
        out.push({
          type: 'exercise',
          key: item.key,
          id: item.key,
          name: item.name,
          measure: item.measure,
          area,
        });
      }
    }
    return out;
  }, [day, taken, needle, query]);

  const pick = (key: string, name: string, measure: GymMeasure, area?: string) => {
    haptic.selection();
    finishExercisePick({ key, name, measure, area });
    router.back();
  };

  // "Dumbell tricep" is a lift the server knows. Without signal it is added as typed, and
  // sorted out when the day is saved.
  const addTyped = async (name: string) => {
    if (identifying.current) return;
    identifying.current = true;
    try {
      const found = await identifyExercise(name);
      pick(found.key, found.name, found.measure, found.area);
    } catch {
      pick(name.toLowerCase(), name, 'weight');
    } finally {
      identifying.current = false;
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title="Add exercise" fallbackHref="/(tabs)/gym" />
      <View style={[styles.search, continuous]}>
        <HugeiconsIcon icon={Search01Icon} size={17} color={Colors.secondaryLabel} strokeWidth={2} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search, or type your own"
          placeholderTextColor={Colors.placeholder}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          autoFocus
          returnKeyType="done"
          accessibilityLabel="Search exercises"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search">
            <HugeiconsIcon icon={Cancel01Icon} size={16} color={Colors.tertiaryLabel} strokeWidth={2.4} />
          </Pressable>
        ) : null}
      </View>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: ScreenMargin, paddingBottom: keyboard + LIST_END }}
        renderItem={({ item: row }) => {
          if (row.type === 'heading') {
            return (
              <AppText variant="footnote" weight="600" color="secondary" style={styles.heading}>
                {row.title}
              </AppText>
            );
          }
          if (row.type === 'add') {
            return (
              <Pressable
                onPress={() => void addTyped(row.name)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
                <AreaIcon area="other" />
                <AppText variant="body" color="tint" numberOfLines={2} style={styles.rowText}>
                  Add “{row.name}”
                </AppText>
              </Pressable>
            );
          }
          return (
            <Pressable
              onPress={() => pick(row.id, row.name, row.measure)}
              accessibilityRole="button"
              accessibilityLabel={row.name}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
              <AreaIcon area={row.area} />
              <View style={styles.rowText}>
                <AppText variant="body" numberOfLines={2}>
                  {row.name}
                </AppText>
                {row.detail ? (
                  <AppText variant="footnote" color="secondary" numberOfLines={1}>
                    {row.detail}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: Colors.groupedBackground,
    },
    search: {
      height: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      marginHorizontal: ScreenMargin,
      marginBottom: 8,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
    },
    searchInput: {
      ...Typography.body,
      flex: 1,
      minWidth: 0,
      color: Colors.label,
      paddingVertical: 0,
    },
    heading: {
      marginTop: 16,
      marginBottom: 4,
    },
    row: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 8,
    },
    rowPressed: {
      opacity: 0.55,
    },
    rowText: {
      flex: 1,
      minWidth: 0,
    },
  })
);
