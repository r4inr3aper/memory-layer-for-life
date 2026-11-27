/**
 * Review ('/review-memories', ADR-083): what an import found, before any of it counts. Keep,
 * edit, or remove one at a time, or a whole group at once. Leaving is fine: everything waits
 * here until it is dealt with.
 */

import { Cancel01Icon, CheckmarkCircle02Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, type ListRenderItemInfo, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MemoryEditorModal, type MemoryDraft } from '@/components/memories/MemoryEditorModal';
import { ChoiceChip } from '@/components/tasks/DateTimeFields';
import { AppText, Button, Card, EmptyState, IconButton, ScreenHeader } from '@/components/ui';
import { Radius, ScreenMargin, continuous } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useRequireSession } from '@/hooks/useRequireSession';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { acceptMemories, changeMemoryStatus, listMyMemories, removeMemories, updateMemory } from '@/lib/api/memories';
import type { MemoryItem, UpdateMemoryBody } from '@/lib/api/types';
import { confirmAsync } from '@/lib/dialogs';
import { haptic } from '@/lib/haptics';
import { memoryTypeLabel } from '@/lib/memories';
import { queryClient, queryKeys } from '@/lib/query';
import { chunks, inGroup, REVIEW_GROUPS } from '@/lib/reviewMemories';

const PAGE = 100;
const MOST = 2000;
const BATCH = 100;

async function loadAll(signal?: AbortSignal): Promise<MemoryItem[]> {
  const all: MemoryItem[] = [];
  while (all.length < MOST) {
    const page = await listMyMemories({ status: ['proposed'], limit: PAGE, offset: all.length, order: 'oldest' }, signal);
    all.push(...page.items);
    if (page.items.length < PAGE) break;
  }
  return all;
}

function drop(ids: Set<string>) {
  queryClient.setQueryData<MemoryItem[]>(queryKeys.memoriesToReview, (current) =>
    current?.filter((item) => !ids.has(item.id))
  );
}

export default function ReviewMemoriesScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();
  const hasSession = useRequireSession();
  const query = useQuery({
    queryKey: queryKeys.memoriesToReview,
    queryFn: ({ signal }) => loadAll(signal),
    enabled: hasSession,
  });
  const [groupId, setGroupId] = useState('all');
  const [editing, setEditing] = useState<MemoryItem | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const items = useMemo(() => query.data ?? [], [query.data]);
  const group = REVIEW_GROUPS.find((item) => item.id === groupId) ?? REVIEW_GROUPS[0];
  const shown = useMemo(() => items.filter((item) => inGroup(item, group)), [items, group]);
  const counts = useMemo(
    () => new Map(REVIEW_GROUPS.map((item) => [item.id, items.filter((memory) => inGroup(memory, item)).length])),
    [items]
  );

  const keep = useCallback(async (memory: MemoryItem) => {
    haptic.light();
    drop(new Set([memory.id]));
    try {
      await changeMemoryStatus(memory.id, 'accept');
    } catch (error) {
      showToast(getErrorMessage(error, 'Could not keep that'));
      void queryClient.invalidateQueries({ queryKey: queryKeys.memoriesToReview });
    }
  }, []);

  const remove = useCallback(async (memory: MemoryItem) => {
    haptic.light();
    drop(new Set([memory.id]));
    try {
      await changeMemoryStatus(memory.id, 'retract');
      showToast('Removed', 4000, {
        label: 'Undo',
        onPress: () => {
          void changeMemoryStatus(memory.id, 'restore').then(() =>
            queryClient.invalidateQueries({ queryKey: queryKeys.memoriesToReview })
          );
        },
      });
    } catch (error) {
      showToast(getErrorMessage(error, 'Could not remove that'));
      void queryClient.invalidateQueries({ queryKey: queryKeys.memoriesToReview });
    }
  }, []);

  const applyToAll = async (action: 'keep' | 'remove') => {
    const count = shown.length;
    if (!count || isWorking) return;
    const name = group.id === 'all' ? 'everything' : group.label.toLowerCase();
    const confirmed = await confirmAsync({
      title: action === 'keep' ? `Keep ${count}?` : `Remove ${count}?`,
      message: action === 'keep' ? `Keeps all of ${name} here.` : `Takes all of ${name} here out. Zoop won't use them.`,
      confirmText: action === 'keep' ? 'Keep all' : 'Remove all',
      destructive: action === 'remove',
    });
    if (!confirmed) return;
    setIsWorking(true);
    const ids = shown.map((item) => item.id);
    try {
      for (const batch of chunks(ids, BATCH)) {
        await (action === 'keep' ? acceptMemories(batch) : removeMemories(batch));
        drop(new Set(batch));
      }
      track('review_bulk', { action, group: group.id, count });
      haptic.success();
      setGroupId('all');
    } catch (error) {
      haptic.error();
      showToast(getErrorMessage(error, 'Some could not be changed'), 4000);
      void queryClient.invalidateQueries({ queryKey: queryKeys.memoriesToReview });
    } finally {
      setIsWorking(false);
    }
  };

  // Saving an edit is also a yes: they read it and fixed it.
  const saveEdit = async (draft: MemoryDraft) => {
    if (!editing) return;
    const body: UpdateMemoryBody = {};
    if (draft.content !== (editing.display_text ?? editing.content)) body.content = draft.content;
    if (draft.memory_type !== editing.memory_type) body.memory_type = draft.memory_type;
    if (draft.sensitive !== editing.sensitive) body.sensitive = draft.sensitive;
    const saved = Object.keys(body).length ? await updateMemory(editing.id, body) : editing;
    await changeMemoryStatus(saved.id, 'accept');
    drop(new Set([editing.id]));
    setEditing(null);
    haptic.success();
  };

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<MemoryItem>) => (
      <ReviewRow memory={item} onEdit={setEditing} onKeep={keep} onRemove={remove} />
    ),
    [keep, remove]
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Review"
        fallbackHref="/settings"
        right={<Button title="Later" size="small" variant="gray" analyticsId="review.later" onPress={() => router.back()} />}
      />
      {query.isLoading ? (
        <ActivityIndicator style={styles.spinner} color={Colors.systemGray} />
      ) : items.length === 0 ? (
        <Card style={styles.margin}>
          <EmptyState compact icon={CheckmarkCircle02Icon} title="Nothing to review" message="Anything new from an import lands here." actionTitle="See your memories" onAction={() => router.replace('/memories')} />
        </Card>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <View style={styles.header}>
              <AppText variant="subheadline" color="secondary">
                {`${items.length} waiting. Keep what's right, fix what's close, remove the rest.`}
              </AppText>
              <View style={styles.chips}>
                {REVIEW_GROUPS.filter((item) => item.id === 'all' || (counts.get(item.id) ?? 0) > 0).map((item) => (
                  <ChoiceChip
                    key={item.id}
                    label={`${item.label} ${counts.get(item.id) ?? 0}`}
                    selected={groupId === item.id}
                    onPress={() => {
                      haptic.selection();
                      setGroupId(item.id);
                    }}
                  />
                ))}
              </View>
              <View style={styles.bulk}>
                <Button title={`Keep all ${shown.length}`} variant="tinted" size="small" loading={isWorking} analyticsId="review.keep_all" onPress={() => void applyToAll('keep')} />
                <Button title={`Remove all ${shown.length}`} variant="gray" size="small" disabled={isWorking} analyticsId="review.remove_all" onPress={() => void applyToAll('remove')} />
              </View>
            </View>
          }
        />
      )}
      {editing ? (
        <MemoryEditorModal
          visible
          title="Edit"
          confirmText="Save and keep"
          initial={{
            memory_type: editing.memory_type,
            content: editing.display_text ?? editing.content,
            sensitive: editing.sensitive,
          } as MemoryDraft}
          onClose={() => setEditing(null)}
          onSubmit={saveEdit}
        />
      ) : null}
    </SafeAreaView>
  );
}

const ReviewRow = React.memo(function ReviewRow({
  memory,
  onEdit,
  onKeep,
  onRemove,
}: {
  memory: MemoryItem;
  onEdit: (memory: MemoryItem) => void;
  onKeep: (memory: MemoryItem) => void;
  onRemove: (memory: MemoryItem) => void;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.row, continuous]}>
      <Pressable style={styles.rowText} onPress={() => onEdit(memory)} accessibilityRole="button" accessibilityHint="Opens it to edit">
        <AppText variant="body" numberOfLines={5}>
          {memory.display_text ?? memory.content}
        </AppText>
        <AppText variant="footnote" color="secondary">
          {memoryTypeLabel(memory.memory_type)}
          {memory.sensitive ? ' · Private' : ''}
        </AppText>
      </Pressable>
      <View style={styles.rowActions}>
        <IconButton icon={Cancel01Icon} variant="plain" size={36} iconSize={17} onPress={() => onRemove(memory)} accessibilityLabel="Remove" />
        <IconButton icon={Tick02Icon} variant="tinted" size={36} iconSize={18} onPress={() => onKeep(memory)} accessibilityLabel="Keep" />
      </View>
    </View>
  );
});

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.groupedBackground },
    margin: { marginHorizontal: ScreenMargin, marginTop: 12 },
    spinner: { marginTop: 48 },
    list: { paddingHorizontal: ScreenMargin, paddingBottom: 40, gap: 8 },
    header: { paddingTop: 4, paddingBottom: 6, gap: 12 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    bulk: { flexDirection: 'row', gap: 8 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 14,
      borderRadius: Radius.lg,
      backgroundColor: Colors.secondaryGroupedBackground,
    },
    rowText: { flex: 1, minWidth: 0, gap: 4 },
    rowActions: { flexDirection: 'row', gap: 6 },
  })
);
