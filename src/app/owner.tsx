/**
 * The owner console ('/owner', ADR-078). Who may get in, who is using the app, what it costs,
 * and what stands out. Counts only: nobody's messages or memories are shown here. The server
 * refuses all of it to anyone but the owner; this screen only reads what it is given.
 */

import { Cancel01Icon, Crown02Icon } from '@hugeicons/core-free-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Tile, TileBody, TileDisplay, TileKicker } from '@/components/today/Tile';
import {
  BottomSheet,
  Button,
  EmptyState,
  IconButton,
  ListRow,
  ListSection,
  ScreenHeader,
} from '@/components/ui';
import { Radius, ScreenMargin, Typography, continuous } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useScreenReady } from '@/hooks/useScreenReady';
import { getErrorMessage } from '@/lib/api/client';
import {
  addAccess,
  getAccess,
  getOwnerOverview,
  getOwnerPeople,
  removeAccess,
  setPersonLimit,
} from '@/lib/api/owner';
import type { AccessEntry, OwnerPerson } from '@/lib/api/types';
import { confirmAsync } from '@/lib/dialogs';
import { formatRelativeTime } from '@/lib/formatTime';
import { haptic } from '@/lib/haptics';
import { queryClient, queryKeys } from '@/lib/query';

const LIMITS: { label: string; value: number | null }[] = [
  { label: 'Default', value: null },
  { label: '100 a day', value: 100 },
  { label: '500 a day', value: 500 },
  { label: 'No limit', value: 0 },
];

function money(value: number): string {
  return `$${value < 10 ? value.toFixed(2) : Math.round(value)}`;
}

function limitLabel(limit: number | null): string {
  if (limit === null) return 'Default limit';
  return limit === 0 ? 'No limit' : `${limit} a day`;
}

function statusOf(entry: AccessEntry): string {
  if (entry.is_owner) return 'Owner';
  if (entry.locked) return 'Set on the server';
  return entry.joined ? 'Joined' : 'Invited, not signed in yet';
}

export default function OwnerScreen() {
  const router = useRouter();
  const styles = useStyles();
  const overview = useQuery({ queryKey: queryKeys.ownerOverview, queryFn: ({ signal }) => getOwnerOverview(signal) });
  const access = useQuery({ queryKey: queryKeys.ownerAccess, queryFn: ({ signal }) => getAccess(signal) });
  const people = useQuery({ queryKey: queryKeys.ownerPeople, queryFn: ({ signal }) => getOwnerPeople(signal) });
  useScreenReady('owner', overview.data !== undefined, !overview.isFetchedAfterMount);
  const [editing, setEditing] = useState<OwnerPerson | null>(null);
  const data = overview.data;

  if (overview.isError && !data) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <ScreenHeader title="Owner console" fallbackHref="/settings" />
        <EmptyState icon={Crown02Icon} title="Couldn't open the console" message={getErrorMessage(overview.error, 'Try again in a moment.')} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title="Owner console" fallbackHref="/settings" />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {data ? (
          <View style={styles.grid}>
            <View style={styles.pair}>
              <Stat color="indigo" pattern="stars" kicker="People" value={String(data.people)} line={`${data.active_week} this week`} />
              <Stat color="mint" pattern="dots" kicker="Active today" value={String(data.active_today)} line={`of ${data.people}`} />
            </View>
            <View style={styles.pair}>
              <Stat color="sky" pattern="grid" kicker="Messages today" value={String(data.messages_today)} line={`${data.messages_month} in 30 days`} />
              <Stat color="marigold" pattern="waves" kicker="Cost, 30 days" value={money(data.cost_month_usd)} line={`${money(data.cost_today_usd)} today`} />
            </View>
          </View>
        ) : null}

        <ListSection>
          <ListRow title="App analytics" subtitle="Who comes back, what they use, what's slow" accessory="chevron" onPress={() => router.push('/owner-analytics')} />
        </ListSection>

        <AccessSection entries={access.data?.entries ?? []} inviteOnly={access.data?.invite_only ?? true} />

        {people.data ? (
          <ListSection header="People" footer="Counts only. Nobody's messages or memories are shown here.">
            {people.data.map((person) => (
              <ListRow
                key={person.id}
                title={person.name ?? person.email ?? 'No name'}
                subtitle={`${person.messages_today} today · ${person.messages_month} in 30 days · ${money(person.cost_month_usd)} · ${limitLabel(person.daily_limit)}`}
                value={person.closed ? 'Closed' : person.last_seen ? formatRelativeTime(person.last_seen) : 'Never'}
                onPress={() => setEditing(person)}
              />
            ))}
          </ListSection>
        ) : null}

        {data && data.features.length > 0 ? (
          <ListSection header="What people use">
            {data.features.map((feature) => (
              <ListRow key={feature.key} title={feature.label} value={`${feature.people} · ${feature.adoption}%`} />
            ))}
          </ListSection>
        ) : null}

        {data && (data.insights.length > 0 || data.failed_calls_today > 0 || data.push_devices === 0) ? (
          <ListSection header="What stands out">
            {[
              ...(data.push_devices === 0
                ? [<ListRow key="push" title="No phone can receive server push yet" subtitle="Reminders still fire from each phone. Routine results need Firebase set up (docs/DEPLOYMENT.md, 6.4)." subtitleLines={3} />]
                : []),
              ...(data.failed_calls_today > 0
                ? [<ListRow key="failed" title={`${data.failed_calls_today} failed model ${data.failed_calls_today === 1 ? 'call' : 'calls'} today`} />]
                : []),
              ...data.insights.map((insight, index) => (
                <ListRow key={index} title={insight.title ?? ''} subtitle={insight.detail ?? insight.body} numberOfLines={2} subtitleLines={3} />
              )),
            ]}
          </ListSection>
        ) : null}
      </ScrollView>

      <LimitSheet person={editing} onClose={() => setEditing(null)} />
    </SafeAreaView>
  );
}

function Stat({
  color,
  pattern,
  kicker,
  value,
  line,
}: {
  color: 'indigo' | 'mint' | 'sky' | 'marigold';
  pattern: 'stars' | 'dots' | 'grid' | 'waves';
  kicker: string;
  value: string;
  line: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.cell}>
      <Tile color={color} size="wide" pattern={pattern} patternSeed={kicker}>
        <TileKicker>{kicker}</TileKicker>
        <TileDisplay variant="number" numberOfLines={1}>
          {value}
        </TileDisplay>
        <TileBody numberOfLines={1}>{line}</TileBody>
      </Tile>
    </View>
  );
}

function AccessSection({ entries, inviteOnly }: { entries: AccessEntry[]; inviteOnly: boolean }) {
  const styles = useStyles();
  const Colors = usePalette();
  const [email, setEmail] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const add = async () => {
    const address = email.trim();
    if (!address || isAdding) return;
    setIsAdding(true);
    try {
      const view = await addAccess(address);
      queryClient.setQueryData(queryKeys.ownerAccess, view);
      setEmail('');
      haptic.success();
      showToast(`${address} can sign in now`);
    } catch (error) {
      haptic.error();
      showToast(getErrorMessage(error, "Couldn't add that email"), 3500);
    } finally {
      setIsAdding(false);
    }
  };

  const remove = async (entry: AccessEntry) => {
    const confirmed = await confirmAsync({
      title: `Remove ${entry.email}?`,
      message: "They won't be able to use the app. What they've saved is kept.",
      confirmText: 'Remove',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      queryClient.setQueryData(queryKeys.ownerAccess, await removeAccess(entry.email));
    } catch (error) {
      showToast(getErrorMessage(error, "Couldn't remove that email"), 3500);
    }
  };

  return (
    <>
      <View style={[styles.addRow, continuous]}>
        <TextInput
          style={styles.addInput}
          value={email}
          onChangeText={setEmail}
          placeholder="Add a friend's email"
          placeholderTextColor={Colors.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          returnKeyType="done"
          onSubmitEditing={() => void add()}
          accessibilityLabel="Email address to let in"
        />
        <Button title="Add" size="small" variant="filled" loading={isAdding} disabled={!email.trim()} analyticsId="owner.add_access" onPress={() => void add()} />
      </View>
      <ListSection
        header="Who can sign in"
        footer={
          inviteOnly
            ? 'Only these people can use the app.'
            : 'Anyone who signs in can use the app. Adding an email makes it invite only.'
        }>
        {entries.map((entry) => (
          <ListRow
            key={entry.email}
            title={entry.email}
            subtitle={statusOf(entry)}
            accessory={
              entry.locked ? (
                'none'
              ) : (
                <IconButton icon={Cancel01Icon} variant="plain" size={32} iconSize={16} accessibilityLabel={`Remove ${entry.email}`} onPress={() => void remove(entry)} />
              )
            }
          />
        ))}
      </ListSection>
    </>
  );
}

function LimitSheet({ person, onClose }: { person: OwnerPerson | null; onClose: () => void }) {
  const choose = async (value: number | null) => {
    if (!person) return;
    onClose();
    try {
      await setPersonLimit(person.id, value);
      haptic.success();
      showToast('Limit changed');
    } catch (error) {
      showToast(getErrorMessage(error, "Couldn't change the limit"), 3500);
    }
  };
  return (
    <BottomSheet visible={person !== null} onClose={onClose} title={person?.name ?? person?.email ?? ''}>
      <ListSection header="Messages a day">
        {LIMITS.map((option) => (
          <ListRow
            key={option.label}
            title={option.label}
            accessory={person?.daily_limit === option.value ? 'check' : 'none'}
            onPress={() => void choose(option.value)}
          />
        ))}
      </ListSection>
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
    grid: {
      gap: 8,
      marginHorizontal: ScreenMargin,
    },
    pair: {
      flexDirection: 'row',
      gap: 8,
    },
    cell: {
      flex: 1,
      minWidth: 0,
    },
    addRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      height: 52,
      paddingLeft: 16,
      paddingRight: 10,
      marginHorizontal: ScreenMargin,
      marginTop: 16,
      marginBottom: 10,
      borderRadius: Radius.lg,
      backgroundColor: Colors.secondaryGroupedBackground,
    },
    addInput: {
      ...Typography.body,
      flex: 1,
      minWidth: 0,
      color: Colors.label,
      paddingVertical: 0,
    },
  })
);
