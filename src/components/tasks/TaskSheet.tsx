/**
 * A task on its own: its words, when it is due, a reminder, and Remove. Tapping a task opens
 * this, never the memory behind it. Save closes at once; the server hears behind that.
 */

import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { ListRow, ListSection } from '@/components/ui/List';
import { showToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/api/client';
import { updateMemory } from '@/lib/api/memories';
import type { LifeOverview, MemoryItem, UpdateMemoryBody } from '@/lib/api/types';
import { haptic } from '@/lib/haptics';
import { dueChoices, reminderLabel, snoozeChoices } from '@/lib/life';
import { MEMORY_CONTENT_MAX_LENGTH } from '@/lib/memories';
import { queryClient, queryKeys } from '@/lib/query';
import { dropTask, refreshTasks } from '@/lib/tasks';
import { ChoiceChip, FieldTextInput } from './DateTimeFields';

const LISTS = ['overdue', 'due_today', 'upcoming', 'later', 'someday', 'reminders'] as const;

export function TaskSheet({
  item,
  today,
  onClose,
}: {
  item: MemoryItem | null;
  today: string;
  onClose: () => void;
}) {
  // The last task stays on the sheet while it slides away.
  const [shown, setShown] = useState<MemoryItem | null>(item);
  const [text, setText] = useState('');
  const [dueOn, setDueOn] = useState<string | null>(null);
  const [remindAt, setRemindAt] = useState<string | null>(null);
  if (item && item !== shown) {
    setShown(item);
    setText(item.content);
    setDueOn(item.due_on);
    setRemindAt(item.remind_at);
  }
  const current = item ?? shown;

  const save = () => {
    if (!current) return;
    const changes: UpdateMemoryBody = {};
    const words = text.trim();
    if (words && words !== current.content) changes.content = words;
    if (dueOn !== current.due_on) changes.due_on = dueOn;
    if (remindAt !== current.remind_at) changes.remind_at = remindAt;
    onClose();
    if (Object.keys(changes).length === 0) return;
    haptic.light();
    const edited: MemoryItem = {
      ...current,
      due_on: dueOn,
      remind_at: remindAt,
      ...(changes.content ? { content: words, title: words } : {}),
    };
    queryClient.setQueryData<LifeOverview>(queryKeys.life, (life) => {
      if (!life) return life;
      const next = { ...life };
      for (const list of LISTS) {
        next[list] = life[list].map((entry) => (entry.id === edited.id ? edited : entry));
      }
      return next;
    });
    updateMemory(current.id, changes)
      .catch((error) => showToast(getErrorMessage(error, 'Could not save that'), 3500))
      .finally(() => void refreshTasks());
  };

  const choices = dueChoices(today);
  const reminders = snoozeChoices();

  return (
    <BottomSheet
      visible={item !== null}
      onClose={onClose}
      title="Task"
      leftAction={{ label: 'Cancel', onPress: onClose }}
      rightAction={{ label: 'Save', onPress: save }}
      scrollable>
      <ListSection>
        <FieldTextInput
          value={text}
          onChangeText={setText}
          maxLength={MEMORY_CONTENT_MAX_LENGTH}
          multiline
          accessibilityLabel="Task"
        />
      </ListSection>

      <ListSection header="Due">
        <View style={styles.chips}>
          <ChoiceChip label="No date" selected={dueOn === null} onPress={() => setDueOn(null)} />
          {choices.map((choice) => (
            <ChoiceChip
              key={choice.label}
              label={choice.label}
              selected={dueOn === choice.value}
              onPress={() => setDueOn(choice.value)}
            />
          ))}
        </View>
      </ListSection>

      <ListSection
        header="Remind me"
        footer={remindAt ? reminderLabel(remindAt) : undefined}>
        <View style={styles.chips}>
          <ChoiceChip label="Off" selected={remindAt === null} onPress={() => setRemindAt(null)} />
          {reminders.map((choice) => (
            <ChoiceChip
              key={choice.label}
              label={choice.label}
              selected={remindAt === choice.value}
              onPress={() => setRemindAt(choice.value)}
            />
          ))}
        </View>
      </ListSection>

      <ListSection>
        <ListRow
          title="Remove"
          action
          destructive
          onPress={() => {
            if (!current) return;
            onClose();
            dropTask(current);
          }}
        />
      </ListSection>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
});
