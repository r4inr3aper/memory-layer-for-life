/**
 * Logging a day ('/workout/log'). Built for between sets: each exercise opens with what to
 * aim for, filled in from last time. Tick a set as done, or type over it, and move on.
 *
 * Nothing waits on the gym's signal. Every change is kept on the phone and queued, the day
 * is saved as a whole, and a set only counts once it is ticked or typed.
 */

import {
  Add01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react-native';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AreaIcon } from '@/components/gym/AreaIcon';
import { AppText, Button, Card, IconButton, ListRow, ListSection, PressableScale, ScreenHeader } from '@/components/ui';
import { Radius, ScreenMargin, Typography, continuous } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { track } from '@/lib/analytics';
import { getGymDay, gymDayPath } from '@/lib/api/gym';
import type { GymDay, GymDayBody, GymKnownLift, GymMeasure, WorkoutFeel } from '@/lib/api/types';
import { confirmAsync } from '@/lib/dialogs';
import {
  canTick,
  clearDraft,
  countSets,
  dayBody,
  dayLabel,
  type DraftExercise,
  type DraftSet,
  awaitExercisePick,
  draftFromDay,
  emptySet,
  loadDraft,
  newRowId,
  type PickedExercise,
  queueBodyWeight,
  queueDay,
  recentDays,
  saveDraft,
  setsFromTarget,
  weekdayLetter,
  isDumbbellLift,
} from '@/lib/gym';
import { haptic } from '@/lib/haptics';
import { isoDate } from '@/lib/life';
import { flushOutbox, isWaiting } from '@/lib/outbox';
import { queryClient, queryKeys } from '@/lib/query';

const SAVE_DELAY_MS = 700;
const DAYS_OFFERED = 7;

const FEELS: { value: WorkoutFeel; label: string }[] = [
  { value: 'strong', label: 'Strong' },
  { value: 'okay', label: 'Okay' },
  { value: 'rough', label: 'Rough' },
];

const COLUMNS: Record<GymMeasure, { first: string; second: string | null }> = {
  weight: { first: 'kg', second: 'reps' },
  body: { first: '+kg', second: 'reps' },
  time: { first: 'seconds', second: null },
  cardio: { first: 'min', second: 'km' },
};

export default function WorkoutLogScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const [on, setOn] = useState(() => params.date ?? isoDate(new Date()));
  // A new day is a new editor: what was on screen is saved as it unmounts.
  return <DayEditor key={on} on={on} onChangeDay={setOn} />;
}

function DayEditor({ on, onChangeDay }: { on: string; onChangeDay: (day: string) => void }) {
  const styles = useStyles();
  const router = useRouter();
  const query = useQuery({
    queryKey: queryKeys.gymDay(on),
    queryFn: ({ signal }) => getGymDay(on, signal),
    staleTime: 0,
  });
  const day = query.data;

  const [exercises, setExercises] = useState<DraftExercise[]>([]);
  const [feel, setFeel] = useState<WorkoutFeel | null>(null);
  const [note, setNote] = useState('');
  const [bodyWeight, setBodyWeight] = useState('');
  const [draftChecked, setDraftChecked] = useState(false);

  // Once the user has changed something, a late answer from the server must not replace it.
  const edited = useRef(false);
  const finished = useRef(false);
  const savedBodyWeight = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ exercises, feel, note, bodyWeight });

  // What was on screen when the phone locked or the app was closed comes back first.
  useEffect(() => {
    let current = true;
    void loadDraft(on).then((draft) => {
      if (!current) return;
      if (draft) {
        edited.current = true;
        setExercises(draft.exercises);
        setFeel(draft.feel);
        setNote(draft.note);
        setBodyWeight(draft.bodyWeight);
      }
      setDraftChecked(true);
    });
    return () => {
      current = false;
    };
  }, [on]);

  useEffect(() => {
    if (!draftChecked || edited.current || !day) return;
    const saved = draftFromDay(day);
    setExercises(saved.exercises);
    setFeel(saved.feel);
    setNote(saved.note);
    setBodyWeight(saved.bodyWeight);
    savedBodyWeight.current = saved.bodyWeight;
  }, [draftChecked, day]);

  const commit = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const state = latest.current;
    const body = dayBody(state);
    void queueDay(on, body);
    if (state.bodyWeight !== savedBodyWeight.current) void queueBodyWeight(on, state.bodyWeight);
    return body;
  };

  // Every change is kept on the phone at once and queued after a short pause.
  useEffect(() => {
    latest.current = { exercises, feel, note, bodyWeight };
    if (!edited.current) return;
    saveDraft({ on, exercises, feel, note, bodyWeight });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void queueDay(on, dayBody(latest.current));
    }, SAVE_DELAY_MS);
  }, [on, exercises, feel, note, bodyWeight]);

  // Leaving by the back button or changing day saves too; Done has nothing left to do here.
  useEffect(
    () => () => {
      if (!edited.current || finished.current) return;
      trackSaved(commit(), on);
      clearDraft();
      void flushOutbox().then(refreshGym);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on leaving
    []
  );

  const knownByKey = useMemo(() => new Map((day?.known ?? []).map((lift) => [lift.key, lift])), [day]);

  const change = (update: (current: DraftExercise[]) => DraftExercise[]) => {
    edited.current = true;
    setExercises(update);
  };
  const changeExercise = (id: string, update: (exercise: DraftExercise) => DraftExercise) =>
    change((current) => current.map((exercise) => (exercise.id === id ? update(exercise) : exercise)));

  const openPicker = () => {
    awaitExercisePick(addExercise);
    router.push({ pathname: '/workout/pick', params: { date: on, taken: exercises.map((item) => item.key).join('|') } });
  };

  const buildExercise = (picked: PickedExercise, known: GymKnownLift | undefined): DraftExercise => ({
    id: newRowId(),
    key: picked.key,
    name: picked.name,
    area: known?.area ?? day?.catalog.find((item) => item.key === picked.key)?.area ?? picked.area ?? 'other',
    measure: known?.measure ?? picked.measure,
    sets: setsFromTarget(known?.measure ?? picked.measure, known?.next ?? null),
  });

  const addExercise = (picked: PickedExercise) => {
    track('gym_exercise_added', { from: knownByKey.has(picked.key) ? 'known' : 'list' });
    change((current) => [...current, buildExercise(picked, knownByKey.get(picked.key))]);
  };

  const repeat = (start: GymDay['starts'][number]) => {
    track('gym_session_repeated', { exercises: start.keys.length });
    haptic.light();
    change(() =>
      start.keys.map((key, index) => {
        const known = knownByKey.get(key);
        const listed = day?.catalog.find((item) => item.key === key);
        return buildExercise(
          { key, name: start.names[index], measure: listed?.measure ?? 'weight' },
          known
        );
      })
    );
  };

  // The order is part of the record: the last exercise of a session has less left in the tank.
  const moveUp = (id: string) => {
    haptic.selection();
    track('gym_exercise_moved');
    change((current) => {
      const index = current.findIndex((item) => item.id === id);
      if (index <= 0) return current;
      const next = [...current];
      [next[index - 1], next[index]] = [next[index], next[index - 1]];
      return next;
    });
  };

  const removeExercise = async (exercise: DraftExercise) => {
    if (exercise.sets.some((set) => set.done)) {
      const confirmed = await confirmAsync({
        title: `Remove ${exercise.name}?`,
        message: 'The sets you logged for it today go too.',
        confirmText: 'Remove',
        destructive: true,
      });
      if (!confirmed) return;
    }
    change((current) => current.filter((item) => item.id !== exercise.id));
  };

  const finish = () => {
    finished.current = true;
    const body = commit();
    clearDraft();
    const sets = countSets(body);
    if (edited.current) trackSaved(body, on);
    haptic.success();
    router.back();
    if (edited.current) void reportSaved(on, sets);
  };

  const days = recentDays(DAYS_OFFERED);
  const hasExercises = exercises.length > 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <ScreenHeader
        title={dayLabel(on)}
        fallbackHref="/(tabs)/gym"
        right={<Button title="Done" size="small" variant="filled" analyticsId="gym.done" onPress={finish} />}
      />
      <KeyboardAvoidingView behavior="padding" style={styles.scroll}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}>
        {days.includes(on) ? (
          <View style={styles.days}>
            {days.map((item) => (
              <PressableScale
                key={item}
                onPress={() => {
                  if (item === on) return;
                  haptic.selection();
                  onChangeDay(item);
                }}
                accessibilityRole="button"
                accessibilityLabel={dayLabel(item)}
                accessibilityState={{ selected: item === on }}
                containerStyle={styles.dayCell}
                style={[styles.day, item === on && styles.daySelected, continuous]}>
                <AppText variant="caption2" weight="600" color={item === on ? 'inverse' : 'secondary'}>
                  {weekdayLetter(item)}
                </AppText>
                <AppText variant="subheadline" weight="700" color={item === on ? 'inverse' : 'primary'}>
                  {Number(item.slice(8))}
                </AppText>
              </PressableScale>
            ))}
          </View>
        ) : null}

        {exercises.map((exercise, index) => (
          <ExerciseCard
            onMoveUp={index > 0 ? () => moveUp(exercise.id) : undefined}
            key={exercise.id}
            exercise={exercise}
            known={knownByKey.get(exercise.key)}
            onChange={(update) => changeExercise(exercise.id, update)}
            onRemove={() => void removeExercise(exercise)}
          />
        ))}

        <View style={styles.margin}>
          <Button
            title="Add exercise"
            variant={hasExercises ? 'tinted' : 'filled'}
            size="large"
            block
            icon={Add01Icon}
            analyticsId="gym.add_exercise"
            onPress={openPicker}
          />
        </View>

        {!hasExercises && day && day.starts.length > 0 ? (
          <ListSection header="Or repeat a session" style={styles.section}>
            {day.starts.map((start) => (
              <ListRow
                key={start.on}
                title={`${start.title} · ${dayLabel(start.on)}`}
                subtitle={start.summary}
                onPress={() => repeat(start)}
              />
            ))}
          </ListSection>
        ) : null}

        {hasExercises ? (
          <View style={[styles.margin, styles.section]}>
            <Card style={styles.wrapUp}>
              <AppText variant="footnote" weight="600" color="secondary">
                How did it feel?
              </AppText>
              <View style={styles.feels}>
                {FEELS.map((option) => {
                  const selected = feel === option.value;
                  return (
                    <PressableScale
                      key={option.value}
                      onPress={() => {
                        haptic.selection();
                        edited.current = true;
                        setFeel(selected ? null : option.value);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      containerStyle={styles.feelCell}
                      style={[styles.feel, selected && styles.feelSelected, continuous]}>
                      <AppText variant="subheadline" weight="600" color={selected ? 'inverse' : 'primary'}>
                        {option.label}
                      </AppText>
                    </PressableScale>
                  );
                })}
              </View>
              <PlainField
                label="Note"
                value={note}
                onChange={(value) => {
                  edited.current = true;
                  setNote(value);
                }}
                placeholder="A niggle, a new grip, anything"
                maxLength={500}
              />
              <PlainField
                label="Body weight"
                value={bodyWeight}
                onChange={(value) => {
                  edited.current = true;
                  setBodyWeight(value);
                }}
                placeholder="kg"
                keyboardType="decimal-pad"
              />
            </Card>
          </View>
        ) : null}
      </ScrollView>

      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function trackSaved(body: GymDayBody, on: string) {
  track('gym_saved', {
    exercises: body.exercises.length,
    sets: countSets(body),
    source: 'app',
    feel: body.feel ?? 'none',
    past_day: on !== isoDate(new Date()),
  });
}

function refreshGym() {
  return queryClient.invalidateQueries({ queryKey: queryKeys.gym });
}

/** Once the day has left the phone: says what it earned, or that it is still waiting. */
async function reportSaved(on: string, sets: number) {
  await flushOutbox();
  if (isWaiting(gymDayPath(on))) {
    showToast("Saved on this phone. It'll sync when you're back online.", 3500);
    return;
  }
  void refreshGym();
  if (sets === 0) return;
  try {
    const day = await queryClient.fetchQuery({
      queryKey: queryKeys.gymDay(on),
      queryFn: ({ signal }) => getGymDay(on, signal),
      staleTime: 0,
    });
    const [first, ...others] = day.records;
    if (first) {
      showToast(`New best: ${first.name} ${first.label}${others.length ? ` +${others.length} more` : ''}`, 3500);
      return;
    }
  } catch {
    // The workout is saved; only the news about it was missed.
  }
  showToast('Workout saved');
}

function ExerciseCard({
  exercise,
  known,
  onChange,
  onRemove,
  onMoveUp,
}: {
  exercise: DraftExercise;
  known: GymKnownLift | undefined;
  onChange: (update: (exercise: DraftExercise) => DraftExercise) => void;
  onRemove: () => void;
  onMoveUp?: () => void;
}) {
  const styles = useStyles();
  const columns = COLUMNS[exercise.measure];

  const changeSet = (id: string, update: (set: DraftSet) => DraftSet) =>
    onChange((current) => ({
      ...current,
      sets: current.sets.map((set) => (set.id === id ? update(set) : set)),
    }));

  const addSet = () => {
    haptic.light();
    onChange((current) => {
      const previous = current.sets[current.sets.length - 1];
      const copy = previous ? { ...previous, id: newRowId(), done: false } : emptySet();
      return { ...current, sets: [...current.sets, copy] };
    });
  };

  const removeSet = () =>
    onChange((current) => ({ ...current, sets: current.sets.slice(0, -1) }));

  return (
    <Card style={styles.exercise} containerStyle={styles.exerciseOuter}>
      <View style={styles.exerciseTop}>
        <AreaIcon area={exercise.area ?? 'other'} size={28} />
        <AppText variant="headline" numberOfLines={1} style={styles.exerciseName}>
          {exercise.name}
        </AppText>
        {onMoveUp ? (
          <IconButton
            icon={ArrowUp01Icon}
            variant="plain"
            size={32}
            iconSize={16}
            onPress={onMoveUp}
            accessibilityLabel={`Do ${exercise.name} earlier`}
            analyticsId="gym.move_up"
          />
        ) : null}
        <IconButton icon={Cancel01Icon} variant="plain" size={32} iconSize={16} onPress={onRemove} accessibilityLabel={`Remove ${exercise.name}`} />
      </View>
      {isDumbbellLift(exercise.name) ? (
        <AppText variant="footnote" color="secondary">
          Weight of one dumbbell
        </AppText>
      ) : null}
      {known ? (
        <AppText variant="footnote" color="secondary">
          Last: {known.last_summary}
          {known.next ? `  ·  Aim: ${known.next.text}` : ''}
        </AppText>
      ) : null}

      <View style={styles.setHeader}>
        <AppText variant="caption2" color="tertiary" style={styles.setNumber}>
          SET
        </AppText>
        <AppText variant="caption2" color="tertiary" style={styles.columnTitle}>
          {columns.first.toUpperCase()}
        </AppText>
        {columns.second ? (
          <AppText variant="caption2" color="tertiary" style={styles.columnTitle}>
            {columns.second.toUpperCase()}
          </AppText>
        ) : null}
        <View style={styles.tickSlot} />
      </View>

      {exercise.sets.map((set, index) => (
        <SetRow
          key={set.id}
          number={index + 1}
          measure={exercise.measure}
          set={set}
          onChange={(update) => changeSet(set.id, update)}
        />
      ))}

      <View style={styles.setActions}>
        <Button title="Add set" variant="gray" size="small" onPress={addSet} />
        {exercise.sets.length > 1 ? <Button title="Remove set" variant="plain" size="small" onPress={removeSet} /> : null}
      </View>
    </Card>
  );
}

function SetRow({
  number,
  measure,
  set,
  onChange,
}: {
  number: number;
  measure: GymMeasure;
  set: DraftSet;
  onChange: (update: (set: DraftSet) => DraftSet) => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const timed = measure === 'time' || measure === 'cardio';
  const first = timed ? ('time' as const) : ('weight' as const);
  const second = timed ? (measure === 'cardio' ? ('km' as const) : null) : ('reps' as const);

  // Typing the number means it happened, unless the row was emptied.
  const type = (field: 'weight' | 'reps' | 'time' | 'km', value: string) =>
    onChange((current) => {
      const next = { ...current, [field]: value };
      return { ...next, done: value.trim() ? canTick(measure, next) : false };
    });

  const tickable = canTick(measure, set);
  const toggle = () => {
    if (!set.done && !tickable) return;
    haptic.selection();
    onChange((current) => ({ ...current, done: !current.done }));
  };

  const field = (name: 'weight' | 'reps' | 'time' | 'km', label: string) => (
    <TextInput
      style={[styles.input, continuous, set.done ? styles.inputDone : styles.inputSuggested]}
      value={set[name]}
      onChangeText={(value) => type(name, value)}
      keyboardType={name === 'reps' ? 'number-pad' : 'decimal-pad'}
      selectTextOnFocus
      placeholder="–"
      placeholderTextColor={Colors.placeholder}
      accessibilityLabel={`Set ${number}, ${label}`}
    />
  );

  return (
    <View style={styles.setRow}>
      <AppText variant="subheadline" weight="600" color="secondary" style={styles.setNumber}>
        {number}
      </AppText>
      {field(first, COLUMNS[measure].first)}
      {second ? field(second, COLUMNS[measure].second ?? second) : null}
      <Pressable
        onPress={toggle}
        hitSlop={8}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: set.done, disabled: !set.done && !tickable }}
        accessibilityLabel={`Set ${number} done`}
        style={[styles.tickSlot, styles.tick, set.done && styles.tickDone]}>
        <HugeiconsIcon icon={Tick02Icon} size={18} color={set.done ? Colors.white : tickable ? Colors.tertiaryLabel : Colors.quaternaryFill} strokeWidth={2.6} />
      </Pressable>
    </View>
  );
}

function PlainField({
  label,
  value,
  onChange,
  placeholder,
  keyboardType,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  keyboardType?: 'decimal-pad';
  maxLength?: number;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  return (
    <View style={styles.plainRow}>
      <AppText variant="subheadline" style={styles.plainLabel}>
        {label}
      </AppText>
      <TextInput
        style={styles.plainInput}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={Colors.placeholder}
        keyboardType={keyboardType}
        maxLength={maxLength}
        accessibilityLabel={label}
      />
    </View>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: Colors.groupedBackground,
    },
    scroll: {
      flex: 1,
    },
    content: {
      paddingTop: 4,
      paddingBottom: 40,
    },
    margin: {
      marginHorizontal: ScreenMargin,
    },
    section: {
      marginTop: 16,
    },
    days: {
      flexDirection: 'row',
      gap: 6,
      marginHorizontal: ScreenMargin,
      marginBottom: 12,
    },
    dayCell: {
      flex: 1,
    },
    day: {
      height: 52,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.secondaryGroupedBackground,
    },
    daySelected: {
      backgroundColor: Colors.tint,
    },
    exerciseOuter: {
      marginHorizontal: ScreenMargin,
      marginBottom: 12,
    },
    exercise: {
      gap: 4,
    },
    exerciseTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 32,
    },
    exerciseName: {
      flex: 1,
    },
    setHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 8,
    },
    setNumber: {
      width: 30,
      textAlign: 'center',
    },
    columnTitle: {
      flex: 1,
      textAlign: 'center',
    },
    setRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 6,
    },
    input: {
      ...Typography.headline,
      flex: 1,
      minWidth: 0,
      height: 44,
      borderRadius: Radius.sm + 2,
      backgroundColor: Colors.fill,
      textAlign: 'center',
      paddingVertical: 0,
    },
    inputDone: {
      color: Colors.label,
    },
    inputSuggested: {
      color: Colors.tertiaryLabel,
    },
    tickSlot: {
      width: 44,
    },
    tick: {
      height: 44,
      borderRadius: Radius.sm + 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.fill,
    },
    tickDone: {
      backgroundColor: Colors.systemGreen,
    },
    setActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 10,
    },
    wrapUp: {
      gap: 10,
    },
    feels: {
      flexDirection: 'row',
      gap: 8,
    },
    feelCell: {
      flex: 1,
    },
    feel: {
      height: 44,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.fill,
    },
    feelSelected: {
      backgroundColor: Colors.tint,
    },
    plainRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minHeight: 44,
    },
    plainLabel: {
      width: 96,
    },
    plainInput: {
      ...Typography.subheadline,
      flex: 1,
      color: Colors.label,
      paddingVertical: 0,
    },
  })
);
