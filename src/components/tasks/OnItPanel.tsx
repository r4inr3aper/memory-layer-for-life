/**
 * OnItPanel: what Zoop is staying on, one row each. The circle finishes it, with Undo.
 * Tapping shows where it stands. New asks Zoop to stay on something, and it lands here.
 */

import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Target02Icon } from '@hugeicons/core-free-icons';
import { AppText, BottomSheet, EmptyState, ListRow, ListSection } from '@/components/ui';
import { Radius, ScreenMargin, Typography } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/api/client';
import { closeFollowUp, createFollowUp, listFollowUps, reopenFollowUp } from '@/lib/api/followUps';
import type { FollowUp } from '@/lib/api/types';
import { haptic } from '@/lib/haptics';
import { queryClient, queryKeys } from '@/lib/query';
import { useQuery } from '@tanstack/react-query';

const UNDO_MS = 5000;

/** "Looks again in 3 days", from when Zoop next checks. */
function nextLook(checkAt: string | null): string {
  if (!checkAt) return 'On it';
  const hours = Math.round((new Date(checkAt).getTime() - Date.now()) / 3_600_000);
  if (hours <= 0) return 'Looking again soon';
  if (hours < 24) return `Looks again in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(hours / 24);
  return `Looks again in ${days} ${days === 1 ? 'day' : 'days'}`;
}

export function OnItPanel({
  isAdding,
  onAddingChange,
}: {
  isAdding: boolean;
  onAddingChange: (isAdding: boolean) => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const query = useQuery({
    queryKey: queryKeys.followUps,
    queryFn: ({ signal }) => listFollowUps(signal),
  });
  const items = query.data ? query.data.filter((item) => item.status === 'open') : null;
  const error = query.error && !query.data ? getErrorMessage(query.error, "Couldn't load this") : null;
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [open, setOpen] = useState<FollowUp | null>(null);
  const [title, setTitle] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch])
  );

  const finish = (item: FollowUp) => {
    haptic.success();
    setOpen(null);
    const before = queryClient.getQueryData<FollowUp[]>(queryKeys.followUps);
    queryClient.setQueryData<FollowUp[]>(queryKeys.followUps, (current) =>
      current?.filter((entry) => entry.id !== item.id)
    );
    const sent = closeFollowUp(item.id, 'done').catch((closeError) => {
      if (before) queryClient.setQueryData(queryKeys.followUps, before);
      showToast(getErrorMessage(closeError, 'Something went wrong'), 3500);
      throw closeError;
    });
    showToast('Done', UNDO_MS, {
      label: 'Undo',
      onPress: () => {
        if (before) queryClient.setQueryData(queryKeys.followUps, before);
        sent
          .then(() => reopenFollowUp(item.id))
          .catch(() => undefined)
          .finally(() => void refetch());
      },
    });
  };

  const add = async () => {
    const text = title.trim();
    if (!text || isSaving) return;
    setIsSaving(true);
    try {
      const created = await createFollowUp(text);
      queryClient.setQueryData<FollowUp[]>(queryKeys.followUps, (current) => [created, ...(current ?? [])]);
      haptic.success();
      setTitle('');
      onAddingChange(false);
    } catch (addError) {
      showToast(getErrorMessage(addError, 'Could not add that'), 3500);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true);
              void refetch().finally(() => setIsRefreshing(false));
            }}
            tintColor={Colors.secondaryLabel}
          />
        }>
        {error ? (
          <EmptyState icon={Target02Icon} title="Couldn't load" message={error} actionTitle="Try again" onAction={() => void refetch()} />
        ) : items === null ? (
          <ActivityIndicator style={styles.spinner} color={Colors.secondaryLabel} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Target02Icon}
            title="Nothing to watch"
            message="Tap New and Zoop keeps an eye on it. It speaks up only when there is news."
          />
        ) : (
          <ListSection>
            {items.map((item) => (
              <ListRow
                key={item.id}
                title={item.title}
                subtitle={item.latest ?? nextLook(item.check_at)}
                accessory="chevron"
                onPress={() => setOpen(item)}
              />
            ))}
          </ListSection>
        )}
      </ScrollView>

      <BottomSheet
        visible={open !== null}
        onClose={() => setOpen(null)}
        title={open?.title}
        rightAction={{ label: 'Close', onPress: () => setOpen(null) }}>
        {open ? (
          <>
            <ListSection>
              <ListRow title="Waiting for" subtitle={open.waiting_for} accessory="none" numberOfLines={4} />
              <ListRow title="Latest" subtitle={open.latest ?? 'No news yet'} accessory="none" numberOfLines={4} />
              <ListRow title="Next check" subtitle={nextLook(open.check_at)} accessory="none" />
            </ListSection>
            <ListSection>
              <ListRow title="Mark as done" action onPress={() => finish(open)} />
            </ListSection>
          </>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={isAdding}
        onClose={() => onAddingChange(false)}
        dismissible={!isSaving}
        title="Stay on something"
        leftAction={{ label: 'Cancel', onPress: () => onAddingChange(false), disabled: isSaving }}
        rightAction={{ label: 'Add', onPress: () => void add(), disabled: !title.trim(), loading: isSaving }}>
        <View style={styles.sheet}>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="My passport renewal"
            placeholderTextColor={Colors.placeholder}
            style={styles.input}
            maxLength={120}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => void add()}
            accessibilityLabel="What Zoop should stay on"
          />
          <AppText variant="footnote" color="secondary">
            Zoop looks every few days and tells you only when something changes.
          </AppText>
        </View>
      </BottomSheet>
    </>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    scroll: {
      flex: 1,
    },
    content: {
      paddingTop: 4,
      paddingBottom: 32,
    },
    spinner: {
      marginTop: 48,
    },
    sheet: {
      gap: 10,
      paddingHorizontal: ScreenMargin,
      paddingBottom: 12,
    },
    input: {
      ...Typography.body,
      height: 48,
      color: Colors.label,
      backgroundColor: Colors.tertiaryFill,
      borderRadius: Radius.md,
      paddingHorizontal: 14,
    },
  })
);
