/**
 * Import from WhatsApp ('/import-whatsapp', ADR-083): an exported chat becomes memories, and
 * the person looks them over before any of it counts. Reading runs on the server, so they can
 * leave at any point and come back to it from Settings.
 */

import { useQuery } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Button, Card, ListRow, ListSection, ScreenHeader } from '@/components/ui';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useRequireSession } from '@/hooks/useRequireSession';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { listImports, previewWhatsAppImport, startImport } from '@/lib/api/sources';
import type { ChatImportView } from '@/lib/api/types';
import { readBase64 } from '@/lib/attachmentPicker';
import { haptic } from '@/lib/haptics';
import { queryClient, queryKeys } from '@/lib/query';

const POLL_MS = 4000;
// The server's own limit on one import.
const MOST_CONVERSATIONS = 600;

function isReading(item: ChatImportView): boolean {
  return item.status === 'queued' && (item.progress?.waiting ?? 0) > 0;
}

function monthYear(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

export default function ImportWhatsAppScreen() {
  const styles = useStyles();
  const router = useRouter();
  const hasSession = useRequireSession();
  const [preview, setPreview] = useState<ChatImportView | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const imports = useQuery({
    queryKey: queryKeys.imports,
    queryFn: ({ signal }) => listImports(signal),
    enabled: hasSession,
    refetchInterval: (query) => (query.state.data?.some(isReading) ? POLL_MS : false),
  });
  const latest = imports.data?.find((item) => item.status === 'queued') ?? null;

  const choose = async () => {
    if (isBusy) return;
    try {
      // Any type: a renamed export is still an export, and the server says if it isn't.
      const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: false, copyToCacheDirectory: true });
      if (picked.canceled || picked.assets.length === 0) return;
      setIsBusy(true);
      const asset = picked.assets[0];
      const found = await previewWhatsAppImport(asset.name, await readBase64(asset));
      haptic.success();
      setPreview(found);
      setMe(found.participants.length === 1 ? found.participants[0].name : null);
    } catch (error) {
      haptic.error();
      showToast(getErrorMessage(error, 'Could not read that file'), 4500);
    } finally {
      setIsBusy(false);
    }
  };

  const begin = async () => {
    if (!preview || !me || isBusy) return;
    setIsBusy(true);
    try {
      const started = await startImport(preview.id, me, Math.min(preview.all_conversations, MOST_CONVERSATIONS));
      track('import_started', { conversations: started.unit_count ?? 0 });
      haptic.success();
      setPreview(null);
      queryClient.setQueryData<ChatImportView[]>(queryKeys.imports, (current) => [started, ...(current ?? [])]);
      void imports.refetch();
    } catch (error) {
      haptic.error();
      showToast(getErrorMessage(error, 'Could not start the import'), 4500);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title="Import from WhatsApp" fallbackHref="/settings" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {preview ? (
          <>
            <ListSection header={preview.file_name}>
              <ListRow title="Messages" value={String(preview.message_count)} />
              <ListRow title="From" value={`${monthYear(preview.first_message_at)} to ${monthYear(preview.last_message_at)}`} />
              <ListRow title="Conversations" value={String(preview.all_conversations)} />
            </ListSection>
            {preview.participants.length > 1 ? (
              <ListSection header="Which one is you?">
                {preview.participants.map((person) => (
                  <ListRow
                    key={person.name}
                    title={person.name}
                    subtitle={`${person.messages} messages`}
                    accessory={me === person.name ? 'check' : 'none'}
                    onPress={() => {
                      haptic.selection();
                      setMe(person.name);
                    }}
                  />
                ))}
              </ListSection>
            ) : null}
            <AppText variant="footnote" color="tertiary" style={styles.note}>
              {preview.all_conversations > MOST_CONVERSATIONS
                ? `The most recent ${MOST_CONVERSATIONS} conversations are read. `
                : ''}
              Keys and passwords are skipped. Nothing counts until you have looked it over.
            </AppText>
            <View style={styles.actions}>
              <Button title="Import" variant="filled" size="large" block loading={isBusy} disabled={!me} analyticsId="import.start" onPress={() => void begin()} />
              <Button title="Choose another file" variant="plain" size="medium" block onPress={() => setPreview(null)} />
            </View>
          </>
        ) : (
          <>
            {latest ? <Progress item={latest} onReview={() => router.push('/review-memories')} onLater={() => router.back()} /> : null}
            <Card style={styles.margin}>
              <AppText variant="headline">{latest ? 'Import another chat' : 'Bring in your chat'}</AppText>
              <AppText variant="subheadline" color="secondary" style={styles.steps}>
                {'In WhatsApp, open the chat, tap ⋮, then More, then Export chat, and choose Without media. Save the file, then pick it here.'}
              </AppText>
              <Button title="Choose the file" variant={latest ? 'tinted' : 'filled'} size="large" block loading={isBusy} analyticsId="import.choose" onPress={() => void choose()} />
            </Card>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Progress({ item, onReview, onLater }: { item: ChatImportView; onReview: () => void; onLater: () => void }) {
  const styles = useStyles();
  const Colors = usePalette();
  const progress = item.progress ?? { done: 0, failed: 0, waiting: 0, memories: 0 };
  const total = progress.done + progress.failed + progress.waiting;
  const share = total > 0 ? (progress.done + progress.failed) / total : 0;
  const reading = progress.waiting > 0;
  return (
    <Card style={[styles.margin, styles.progress]}>
      <AppText variant="headline">{reading ? 'Reading your messages' : 'All read'}</AppText>
      <AppText variant="subheadline" color="secondary">
        {`${progress.memories} found${reading ? ` so far, ${progress.done + progress.failed} of ${total} conversations` : ''}`}
      </AppText>
      <View style={[styles.track, { backgroundColor: Colors.tertiaryFill }]}>
        <View style={[styles.fill, { width: `${Math.round(share * 100)}%`, backgroundColor: Colors.tint }]} />
      </View>
      {reading ? (
        <AppText variant="footnote" color="tertiary">
          This carries on if you leave. Come back from Settings whenever you like.
        </AppText>
      ) : null}
      {progress.failed > 0 ? (
        <AppText variant="footnote" color="secondary">{`${progress.failed} couldn't be read.`}</AppText>
      ) : null}
      <View style={styles.buttons}>
        <Button title="Review" variant="filled" size="medium" disabled={progress.memories === 0} analyticsId="import.review" onPress={onReview} />
        <Button title="Do it later" variant="gray" size="medium" analyticsId="import.later" onPress={onLater} />
      </View>
    </Card>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.groupedBackground },
    content: { paddingTop: 8, paddingBottom: 40 },
    margin: { marginHorizontal: ScreenMargin },
    steps: { marginTop: 6, marginBottom: 14 },
    progress: { marginBottom: 12, gap: 6 },
    track: { height: 6, borderRadius: 3, overflow: 'hidden', marginVertical: 6 },
    fill: { height: '100%', borderRadius: 3 },
    buttons: { flexDirection: 'row', gap: 8, marginTop: 6 },
    note: { marginHorizontal: ScreenMargin + 4, marginTop: 10 },
    actions: { marginHorizontal: ScreenMargin, marginTop: 16, gap: 4 },
  })
);
