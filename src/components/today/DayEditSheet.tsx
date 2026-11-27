/**
 * What one date holds, changed for that date alone (ADR-081): a late start, a doctor at 3, a
 * day off. The usual week stays as it is. It can also be said in chat.
 */

import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ChoiceChip, FieldTextInput, TimeField } from '@/components/tasks/DateTimeFields';
import { AppText, BottomSheet, ListRow, ListSection } from '@/components/ui';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles } from '@/context/ThemeContext';
import { track } from '@/lib/analytics';
import type { UsualWeek } from '@/lib/api/types';
import { haptic } from '@/lib/haptics';
import { send } from '@/lib/outbox';
import { queryClient, queryKeys } from '@/lib/query';
import { clock12 } from '@/lib/todayBoard';

export interface DayBlockDraft {
  label: string;
  start: string;
  end: string;
}

const QUICK_NAMES = ['Office', 'Commute', 'Work', 'Gym', 'Doctor'];

function toMinutes(clock: string): number {
  const [hour, minute] = clock.split(':').map(Number);
  return hour * 60 + minute;
}

export function DayEditSheet({
  visible,
  on,
  blocks,
  onClose,
  onEditWeek,
  onBackToUsual,
  hasWeek,
}: {
  visible: boolean;
  /** YYYY-MM-DD */
  on: string;
  /** What the day holds now. */
  blocks: DayBlockDraft[];
  onClose: () => void;
  onEditWeek: () => void;
  /** Present when today has been changed. */
  onBackToUsual?: () => void;
  hasWeek: boolean;
}) {
  const styles = useStyles();
  const [draft, setDraft] = useState(blocks);
  const [editing, setEditing] = useState<number | null>(null);

  // Start from the day as it stands every time the sheet opens.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setDraft(blocks);
      setEditing(null);
    }
  }

  const valid = draft.every((block) => block.label.trim() && block.end !== block.start);

  const change = (index: number, next: Partial<DayBlockDraft>) =>
    setDraft((current) => current.map((block, at) => (at === index ? { ...block, ...next } : block)));

  const add = () => {
    haptic.selection();
    setDraft((current) => [...current, { label: '', start: '15:00', end: '16:00' }]);
    setEditing(draft.length);
  };

  const remove = (index: number) => {
    haptic.light();
    setDraft((current) => current.filter((_, at) => at !== index));
    setEditing(null);
  };

  const save = (next: DayBlockDraft[]) => {
    const body = next.map((block) => ({ ...block, label: block.label.trim() }));
    haptic.success();
    track('day_plan_changed', { free: body.length === 0, blocks: body.length });
    queryClient.setQueryData<UsualWeek>(queryKeys.usualWeek, (current) =>
      current
        ? { ...current, days: [...(current.days ?? []).filter((day) => day.on !== on), { on, blocks: body }] }
        : current
    );
    void send(`/me/day-plan/${on}`, 'PUT', { blocks: body }, { collapse: true });
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Change today"
      scrollable
      leftAction={{ label: 'Cancel', onPress: onClose }}
      rightAction={{ label: 'Save', disabled: !valid, onPress: () => save(draft) }}>
      <ListSection footer="This changes today only. Your usual week stays the same.">
        {draft.map((block, index) =>
          editing === index ? (
            <View key={index} style={styles.editing}>
              <FieldTextInput
                value={block.label}
                onChangeText={(label) => change(index, { label })}
                placeholder="What is it?"
                maxLength={40}
                accessibilityLabel="What is it"
              />
              <View style={styles.names}>
                {QUICK_NAMES.map((name) => (
                  <ChoiceChip key={name} label={name} selected={block.label === name} onPress={() => change(index, { label: name })} />
                ))}
              </View>
              <TimeField label="From" value={block.start} onChange={(start) => change(index, { start })} accessibilityLabel="From" />
              <TimeField label="To" value={block.end} onChange={(end) => change(index, { end })} accessibilityLabel="To" />
              {block.end === block.start ? (
                <AppText variant="footnote" color="destructive">
                  Pick a different end time.
                </AppText>
              ) : toMinutes(block.end) < toMinutes(block.start) ? (
                <AppText variant="footnote" color="secondary">
                  Ends the next day.
                </AppText>
              ) : null}
              <ListRow title="Remove" action destructive onPress={() => remove(index)} />
            </View>
          ) : (
            <ListRow
              key={index}
              title={block.label || 'New'}
              value={`${clock12(toMinutes(block.start))} – ${clock12(toMinutes(block.end))}`}
              accessory="chevron"
              onPress={() => setEditing(index)}
            />
          )
        )}
        <ListRow title="Add something" action onPress={add} />
      </ListSection>
      <ListSection>
        <ListRow title="Take the day off" action onPress={() => save([])} />
        {onBackToUsual ? <ListRow title="Back to my usual day" action onPress={onBackToUsual} /> : null}
        <ListRow title={hasWeek ? 'Edit my usual week' : 'Set your usual week'} action onPress={onEditWeek} />
      </ListSection>
    </BottomSheet>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    editing: {
      paddingHorizontal: ScreenMargin,
      paddingVertical: 10,
      gap: 8,
    },
    names: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
  })
);
