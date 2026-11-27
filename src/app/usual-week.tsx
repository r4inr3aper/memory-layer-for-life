/**
 * Your usual week ('/usual-week', ADR-079): what a normal day looks like, so Today can say
 * when you are next free. Saved whole, and instantly: it is your own plan, not a booking.
 */

import { Calendar03Icon } from '@hugeicons/core-free-icons';
import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChoiceChip, FieldTextInput, TimeField } from '@/components/tasks/DateTimeFields';
import {
  AppText,
  BottomSheet,
  Button,
  Card,
  EmptyState,
  ListRow,
  ListSection,
  ScreenHeader,
} from '@/components/ui';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import type { UsualBlock, UsualWeek, WeekdayName } from '@/lib/api/types';
import { getUsualWeek } from '@/lib/api/usualWeek';
import { confirmAsync } from '@/lib/dialogs';
import { haptic } from '@/lib/haptics';
import { openChatWithPrefill } from '@/lib/navigation';
import { send } from '@/lib/outbox';
import { queryClient, queryKeys } from '@/lib/query';
import { clock12 } from '@/lib/todayBoard';

const DAYS: { id: WeekdayName; short: string }[] = [
  { id: 'monday', short: 'Mon' },
  { id: 'tuesday', short: 'Tue' },
  { id: 'wednesday', short: 'Wed' },
  { id: 'thursday', short: 'Thu' },
  { id: 'friday', short: 'Fri' },
  { id: 'saturday', short: 'Sat' },
  { id: 'sunday', short: 'Sun' },
];
const WEEKDAYS: WeekdayName[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const QUICK_NAMES = ['Office', 'Commute', 'Work', 'Gym', 'Family'];
// The shape most working days have, ready to adjust.
const OFFICE_DAY: UsualBlock[] = [
  { label: 'Office', start: '10:00', end: '17:00', days: WEEKDAYS },
  { label: 'Commute', start: '17:00', end: '17:30', days: WEEKDAYS },
  { label: 'Work', start: '17:30', end: '21:00', days: WEEKDAYS },
];

function minutes(clock: string): number {
  const [hour, minute] = clock.split(':').map(Number);
  return hour * 60 + minute;
}

function daysLabel(days: WeekdayName[]): string {
  if (days.length === 7) return 'Every day';
  if (WEEKDAYS.every((day) => days.includes(day)) && days.length === 5) return 'Monday to Friday';
  if (days.length === 2 && days.includes('saturday') && days.includes('sunday')) return 'Weekends';
  return DAYS.filter((day) => days.includes(day.id))
    .map((day) => day.short)
    .join(', ');
}

function save(blocks: UsualBlock[]) {
  const sorted = [...blocks].sort((a, b) => minutes(a.start) - minutes(b.start));
  queryClient.setQueryData<UsualWeek>(queryKeys.usualWeek, { blocks: sorted });
  track('usual_week_saved', { blocks: sorted.length });
  void send('/me/usual-week', 'PUT', { blocks: sorted }, { collapse: true });
}

export default function UsualWeekScreen() {
  const styles = useStyles();
  const week = useQuery({ queryKey: queryKeys.usualWeek, queryFn: ({ signal }) => getUsualWeek(signal) });
  const blocks = week.data?.blocks;
  const [editing, setEditing] = useState<{ index: number | null; block: UsualBlock } | null>(null);

  const addNew = () =>
    setEditing({ index: null, block: { label: '', start: '10:00', end: '17:00', days: WEEKDAYS } });

  const commit = (block: UsualBlock) => {
    const current = blocks ?? [];
    save(
      editing?.index === null || editing === null
        ? [...current, block]
        : current.map((item, index) => (index === editing.index ? block : item))
    );
    haptic.success();
    setEditing(null);
  };

  const remove = async () => {
    if (editing?.index === null || !editing) return;
    const index = editing.index;
    const confirmed = await confirmAsync({
      title: `Remove ${editing.block.label}?`,
      message: 'It comes off your usual week.',
      confirmText: 'Remove',
      destructive: true,
    });
    if (!confirmed) return;
    save((blocks ?? []).filter((_, position) => position !== index));
    setEditing(null);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader
        title="Usual week"
        fallbackHref="/settings"
        right={<Button title="Add" size="small" variant="filled" analyticsId="usual_week.add" onPress={addNew} />}
      />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {!blocks ? (
          week.isError ? (
            <EmptyState icon={Calendar03Icon} title="Couldn't load your week" message={getErrorMessage(week.error, 'Try again in a moment.')} />
          ) : null
        ) : blocks.length === 0 ? (
          <View style={styles.margin}>
            <Card style={styles.empty}>
              <AppText variant="headline">What does a normal day look like?</AppText>
              <AppText variant="subheadline" color="secondary">
                Today uses it to tell you when you are next free. Start from an office day and
                adjust it, or just tell Zoop.
              </AppText>
              <Button
                title="Start with an office day"
                variant="filled"
                size="medium"
                analyticsId="usual_week.template"
                onPress={() => {
                  haptic.light();
                  save(OFFICE_DAY);
                  showToast('Added. Tap any block to change it.');
                }}
              />
              <Button
                title="Tell Zoop"
                variant="plain"
                size="medium"
                analyticsId="usual_week.tell"
                onPress={() => openChatWithPrefill('My usual week: ')}
              />
            </Card>
          </View>
        ) : (
          <ListSection footer="A meeting on your calendar always wins over your usual week.">
            {blocks.map((block, index) => (
              <ListRow
                key={`${block.label}-${index}`}
                title={block.label}
                subtitle={daysLabel(block.days)}
                value={`${clock12(minutes(block.start))} to ${clock12(minutes(block.end))}`}
                onPress={() => setEditing({ index, block })}
              />
            ))}
          </ListSection>
        )}
      </ScrollView>

      {editing ? (
        <BlockSheet
          key={editing.index ?? 'new'}
          initial={editing.block}
          isNew={editing.index === null}
          onClose={() => setEditing(null)}
          onSave={commit}
          onRemove={() => void remove()}
        />
      ) : null}
    </SafeAreaView>
  );
}

function BlockSheet({
  initial,
  isNew,
  onClose,
  onSave,
  onRemove,
}: {
  initial: UsualBlock;
  isNew: boolean;
  onClose: () => void;
  onSave: (block: UsualBlock) => void;
  onRemove: () => void;
}) {
  const styles = useStyles();
  const [label, setLabel] = useState(initial.label);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [days, setDays] = useState<WeekdayName[]>(initial.days);
  const endsAfterStart = minutes(end) > minutes(start);
  const valid = label.trim().length > 0 && days.length > 0 && endsAfterStart;

  const toggle = (day: WeekdayName) => {
    haptic.selection();
    setDays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]));
  };

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={isNew ? 'New block' : 'Edit block'}
      scrollable
      leftAction={{ label: 'Cancel', onPress: onClose }}
      rightAction={{
        label: 'Save',
        disabled: !valid,
        onPress: () => onSave({ label: label.trim(), start, end, days }),
      }}>
      <ListSection>
        <View style={styles.nameCell}>
          <FieldTextInput value={label} onChangeText={setLabel} placeholder="Office" maxLength={40} accessibilityLabel="Name" />
        </View>
      </ListSection>
      <View style={styles.chips}>
        {QUICK_NAMES.map((name) => (
          <ChoiceChip key={name} label={name} selected={label === name} onPress={() => setLabel(name)} />
        ))}
      </View>
      <ListSection footer={endsAfterStart ? undefined : 'It has to end after it starts.'}>
        <TimeField label="From" value={start} onChange={setStart} accessibilityLabel="From" />
        <TimeField label="To" value={end} onChange={setEnd} accessibilityLabel="To" />
      </ListSection>
      <View style={styles.chips}>
        {DAYS.map((day) => (
          <ChoiceChip key={day.id} label={day.short} multiSelect selected={days.includes(day.id)} onPress={() => toggle(day.id)} />
        ))}
      </View>
      {isNew ? null : (
        <ListSection>
          <ListRow title="Remove" action destructive onPress={onRemove} />
        </ListSection>
      )}
    </BottomSheet>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: Colors.groupedBackground,
    },
    content: {
      paddingTop: 4,
      paddingBottom: 40,
    },
    margin: {
      marginHorizontal: ScreenMargin,
    },
    empty: {
      gap: 10,
    },
    nameCell: {
      minHeight: 44,
      justifyContent: 'center',
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginHorizontal: ScreenMargin,
      marginBottom: 12,
    },
  })
);
