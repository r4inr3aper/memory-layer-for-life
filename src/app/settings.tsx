/**
 * Settings ('/settings'), opened from the "⋯" menu and from the foot of the chats panel. One
 * plain list, as iOS Settings is: who is signed in, what Zoop keeps, then the settings. The
 * colour lives on Today and Your mind (ADR-082).
 */

import {
  Book02Icon,
  Brain01Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon,
  Crown02Icon,
  Download01Icon,
  Download04Icon,
  Edit02Icon,
  Folder01Icon,
  Grid02Icon,
  HelpCircleIcon,
  Message01Icon,
  Notification01Icon,
  SparklesIcon,
} from '@hugeicons/core-free-icons';
import { useQuery } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MascotAvatar } from '@/components/common/MascotAvatar';
import { ListRow, ListSection, ScreenHeader, SegmentedControl } from '@/components/ui';
import { Hues } from '@/constants/colors';
import { useAgentProfile } from '@/context/AgentProfileContext';
import {
  APPEARANCE_OPTIONS,
  makeStyles,
  useAppearance,
  usePalette,
} from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useScreenReady } from '@/hooks/useScreenReady';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { deleteAccount, getMe, getStartOverPreview, getUsage, startOver, type StartOverPreview } from '@/lib/api/me';
import { listMyMemories } from '@/lib/api/memories';
import type { AccountDeletion } from '@/lib/api/types';
import { exportMyData } from '@/lib/dataExport';
import { alertAsync, confirmAsync } from '@/lib/dialogs';
import { formatResetTime } from '@/lib/formatTime';
import { haptic } from '@/lib/haptics';
import { queryClient, queryKeys } from '@/lib/query';
import { signOut, signOutDeletedAccount } from '@/lib/session';

export default function SettingsScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();
  const { profile, customAvatarUri } = useAgentProfile();
  const { preference, setPreference } = useAppearance();
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isStartingOver, setIsStartingOver] = useState(false);

  const me = useQuery({ queryKey: queryKeys.me, queryFn: ({ signal }) => getMe(signal) });
  const usage = useQuery({ queryKey: queryKeys.usage, queryFn: ({ signal }) => getUsage(signal) });
  const memories = useQuery({
    queryKey: queryKeys.memoryCount,
    queryFn: ({ signal }) => listMyMemories({ limit: 1 }, signal).then((page) => page.total),
  });
  const toReview = useQuery({
    queryKey: [...queryKeys.memoriesToReview, 'count'],
    queryFn: ({ signal }) => listMyMemories({ limit: 1, status: ['proposed'] }, signal).then((page) => page.total),
  });
  useScreenReady('settings', me.data !== undefined, !me.isFetchedAfterMount);

  // The meter changes with every message: it checks again whenever this screen opens.
  const { refetch: refetchUsage } = usage;
  useFocusEffect(
    useCallback(() => {
      void refetchUsage();
    }, [refetchUsage])
  );

  const name = me.data?.display_name?.split(' ')[0] ?? 'You';

  const handleSignOut = async () => {
    if (isSigningOut) return;
    const confirmed = await confirmAsync({
      title: 'Sign out?',
      message: "You'll need to sign in with Google again to use the app.",
      confirmText: 'Sign out',
      destructive: true,
    });
    if (!confirmed) return;
    setIsSigningOut(true);
    const { error } = await signOut();
    if (error) {
      setIsSigningOut(false);
      showToast(getErrorMessage(error, 'Could not sign out'));
      return;
    }
    showToast('Signed Out');
    router.replace('/');
  };

  const handleStartOver = async () => {
    if (isStartingOver) return;
    let found: StartOverPreview;
    try {
      found = await getStartOverPreview();
    } catch (error) {
      showToast(getErrorMessage(error, 'Could not check what you have'), 4000);
      return;
    }
    const wants = await confirmAsync({
      title: 'Delete all memories and messages?',
      message:
        `${found.memories} memories and ${found.messages} messages in ${found.chats} chats go, for good. ` +
        `Your ${found.workouts} ${found.workouts === 1 ? 'workout stays' : 'workouts stay'}, with your ` +
        'account, usual week, and routines. Export your data first if you want a copy.',
      confirmText: 'Continue',
      destructive: true,
    });
    if (!wants) return;
    const sure = await confirmAsync({
      title: 'This can\u2019t be undone',
      message: 'Delete them now?',
      confirmText: 'Delete everything',
      destructive: true,
    });
    if (!sure) return;
    setIsStartingOver(true);
    try {
      const result = await startOver();
      track('started_over', { memories: result.memories_deleted });
      queryClient.clear();
      haptic.success();
      showToast('All cleared');
      router.replace('/(tabs)/chat');
    } catch (error) {
      haptic.error();
      showToast(getErrorMessage(error, 'Could not delete them'), 4000);
    } finally {
      setIsStartingOver(false);
    }
  };

  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      await exportMyData();
    } catch (error) {
      console.error('Failed to export data:', error);
      showToast(getErrorMessage(error, 'Could not export your data'), 3500);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (isDeleting) return;
    const wantsToDelete = await confirmAsync({
      title: 'Delete your account?',
      message:
        "You'll be signed out and your connected apps disconnected. Your chats and memories " +
        'stay on our servers. Export your data first if you want a copy.',
      confirmText: 'Continue',
      destructive: true,
    });
    if (!wantsToDelete) return;
    const isSure = await confirmAsync({
      title: 'Are you sure?',
      message: "You won't be able to use this account again.",
      confirmText: 'Delete account',
      destructive: true,
    });
    if (!isSure) return;
    setIsDeleting(true);
    let result: AccountDeletion;
    try {
      result = await deleteAccount();
    } catch (error) {
      console.error('Failed to delete account:', error);
      showToast(getErrorMessage(error, 'Could not delete your account'), 3500);
      setIsDeleting(false);
      return;
    }
    const leftConnected = result.apps_not_disconnected;
    if (leftConnected > 0) {
      await alertAsync(
        'Revoke remaining app access',
        `${leftConnected} connected ${leftConnected === 1 ? 'app' : 'apps'} could not be ` +
          `disconnected automatically. Remove Zoop's access in ${
            leftConnected === 1 ? "that app's" : "those apps'"
          } account settings (for example, your Google or Slack security settings).`
      );
    }
    const { error } = await signOutDeletedAccount();
    if (error) console.warn('Sign-out after account deletion failed:', error);
    showToast('Your account was closed');
    router.replace('/');
  };

  const busy = <ActivityIndicator size="small" color={Colors.secondaryLabel} />;
  const today = usage.data;
  const limit = today?.prompt_limit ?? null;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScreenHeader title="Settings" fallbackHref="/(tabs)/chat" />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ListSection>
          <ListRow
            leading={<MascotAvatar size={40} icon={profile.icon} imageUri={customAvatarUri} color={profile.color} />}
            title={name}
            subtitle={me.data?.email ?? ' '}
          />
        </ListSection>

        <ListSection>
          <ListRow
            icon={Brain01Icon}
            iconColor={Hues.purple}
            title="Memories"
            value={memories.data !== undefined ? String(memories.data) : undefined}
            accessory="chevron"
            onPress={() => router.push('/memories')}
          />
          <ListRow
            icon={Folder01Icon}
            iconColor={Hues.blue}
            title="Files & links"
            accessory="chevron"
            onPress={() => router.push('/files')}
          />
          <ListRow
            icon={Download04Icon}
            iconColor={Hues.green}
            title="Import from WhatsApp"
            accessory="chevron"
            onPress={() => router.push('/import-whatsapp')}
          />
          {toReview.data ? (
            <ListRow
              icon={CheckmarkCircle02Icon}
              iconColor={Hues.orange}
              title="To review"
              value={String(toReview.data)}
              accessory="chevron"
              onPress={() => router.push('/review-memories')}
            />
          ) : null}
          <ListRow
            icon={Message01Icon}
            iconColor={Hues.green}
            title="Today's use"
            subtitle={today ? `Starts over ${formatResetTime(today.resets_at)}` : usage.error ? getErrorMessage(usage.error, "Couldn't load today's use") : undefined}
            value={today ? (limit !== null ? `${today.prompts_used} of ${limit}` : String(today.prompts_used)) : undefined}
          />
        </ListSection>

        <ListSection header="Appearance">
          <View style={styles.appearance}>
            <SegmentedControl
              segments={APPEARANCE_OPTIONS.map((option) => ({
                value: option.value,
                label: option.value === 'automatic' ? 'Auto' : option.label,
              }))}
              value={preference}
              onChange={(value) => {
                track('appearance_changed', { value });
                setPreference(value);
              }}
            />
          </View>
        </ListSection>

        {me.data?.is_owner ? (
          <ListSection>
            <ListRow icon={Crown02Icon} iconColor={Hues.orange} title="Owner console" subtitle="Who's in, usage, and analytics" accessory="chevron" onPress={() => router.push('/owner')} />
          </ListSection>
        ) : null}

        <ListSection>
          <ListRow icon={Book02Icon} iconColor={Hues.pink} title="Your story" accessory="chevron" onPress={() => router.push('/story')} />
          <ListRow icon={Calendar03Icon} iconColor={Hues.indigo} title="Usual week" accessory="chevron" onPress={() => router.push('/usual-week')} />
          <ListRow icon={Edit02Icon} iconColor={Hues.purple} title="Your Zoop" subtitle="Name, face, and how it sounds" accessory="chevron" onPress={() => router.push('/your-zoop')} />
          <ListRow icon={Grid02Icon} iconColor={Hues.blue} title="Connected apps" accessory="chevron" onPress={() => router.push('/tools')} />
          <ListRow icon={SparklesIcon} iconColor={Hues.pink} title="Skills" accessory="chevron" onPress={() => router.push('/skills')} />
          <ListRow icon={Notification01Icon} iconColor={Hues.red} title="Notifications" accessory="chevron" onPress={() => router.push('/notifications')} />
        </ListSection>

        <ListSection>
          <ListRow icon={HelpCircleIcon} iconColor={Hues.orange} title="Help & Feedback" accessory="chevron" onPress={() => router.push('/help')} />
          <ListRow
            icon={Download01Icon}
            iconColor={Hues.gray}
            title={isExporting ? 'Preparing your data...' : 'Export my data'}
            onPress={isExporting ? undefined : handleExport}
            accessory={isExporting ? busy : 'none'}
          />
        </ListSection>

        <ListSection>
          <ListRow
            title={isStartingOver ? 'Deleting...' : 'Delete all memories and messages'}
            action
            destructive
            onPress={isStartingOver ? undefined : handleStartOver}
            accessory={isStartingOver ? busy : undefined}
          />
          <ListRow
            title={isSigningOut ? 'Signing out...' : 'Sign Out'}
            action
            destructive
            onPress={isSigningOut ? undefined : handleSignOut}
            accessory={isSigningOut ? busy : undefined}
          />
          <ListRow
            title={isDeleting ? 'Deleting account...' : 'Delete account'}
            action
            destructive
            onPress={isDeleting ? undefined : handleDeleteAccount}
            accessory={isDeleting ? busy : undefined}
          />
        </ListSection>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: Colors.groupedBackground,
    },
    scroll: {
      flex: 1,
    },
    content: {
      paddingTop: 4,
      paddingBottom: 32,
    },
    appearance: {
      padding: 8,
    },
  })
);
