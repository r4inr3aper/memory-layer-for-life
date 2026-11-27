/**
 * Your Zoop ('/your-zoop', ADR-081): its name, its face, and how it sounds. Choosing a manner
 * shows at once what it would say; the same card is what gets shared.
 *
 * It changes how Zoop sounds and nothing else. The note is checked by the server, and what
 * Zoop may do, what it asks before doing, and its own instructions are out of reach here.
 */

import { useQuery } from '@tanstack/react-query';
import * as Sharing from 'expo-sharing';
import React, { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import { EditAgentModal } from '@/components/common/EditAgentModal';
import { MascotAvatar } from '@/components/common/MascotAvatar';
import { ChoiceChip, FieldTextInput } from '@/components/tasks/DateTimeFields';
import { Tile, TileBody, TileDisplay, TileKicker, useTileInk } from '@/components/today/Tile';
import {
  AppText,
  BottomSheet,
  Button,
  Card,
  ListRow,
  ListSection,
  PressableScale,
  ScreenHeader,
  SegmentedControl,
} from '@/components/ui';
import { isDarkInk, TileWash } from '@/constants/colors';
import { continuous, Motion, ScreenMargin } from '@/constants/theme';
import { useAgentProfile } from '@/context/AgentProfileContext';
import { makeStyles } from '@/context/ThemeContext';
import { showToast } from '@/context/ToastContext';
import { useRequireSession } from '@/hooks/useRequireSession';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { getMe, savePersona } from '@/lib/api/me';
import type { Persona } from '@/lib/api/types';
import { copyText } from '@/lib/clipboard';
import { haptic } from '@/lib/haptics';
import {
  DEFAULT_PERSONA,
  describePersona,
  HUMOURS,
  LENGTHS,
  NOTE_MAX,
  readShareCode,
  sampleReply,
  shareCode,
  type SharedZoop,
  vibeOf,
  VIBES,
} from '@/lib/persona';
import { queryClient, queryKeys } from '@/lib/query';

const REPLY_IN = FadeIn.duration(220);

function same(a: Persona, b: Persona): boolean {
  return a.vibe === b.vibe && a.length === b.length && a.humour === b.humour && a.note === b.note;
}

export default function YourZoopScreen() {
  const styles = useStyles();
  const hasSession = useRequireSession();
  const { profile, customAvatarUri, saveProfile } = useAgentProfile();
  const me = useQuery({ queryKey: queryKeys.me, queryFn: ({ signal }) => getMe(signal), enabled: hasSession });
  const saved = me.data?.persona ?? DEFAULT_PERSONA;
  const [draft, setDraft] = useState<Persona | null>(null);
  const persona = draft ?? saved;
  // The name and face from a friend's code, applied with Save.
  const [borrowed, setBorrowed] = useState<Pick<SharedZoop, 'name' | 'icon'> | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isEditingFace, setIsEditingFace] = useState(false);
  const [isPasting, setIsPasting] = useState(false);
  const [pasted, setPasted] = useState('');
  const card = useRef<React.ComponentRef<typeof View>>(null);
  const changed = !same(persona, saved) || borrowed !== null;

  const change = (next: Partial<Persona>) => setDraft({ ...persona, ...next });
  const shownName = borrowed?.name ?? profile.name;
  const shownIcon = borrowed?.icon ?? profile.icon;
  const shownPhoto = borrowed?.icon ? null : customAvatarUri;

  const save = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const updated = await savePersona({ ...persona, note: persona.note.trim() });
      queryClient.setQueryData(queryKeys.me, updated);
      if (borrowed) {
        await saveProfile({
          ...(borrowed.name ? { name: borrowed.name } : {}),
          ...(borrowed.icon ? { icon: borrowed.icon } : {}),
        });
      }
      setDraft(null);
      setBorrowed(null);
      haptic.success();
      track('zoop_saved', { vibe: persona.vibe, length: persona.length, humour: persona.humour, has_note: Boolean(persona.note) });
      showToast('Saved');
    } catch (error) {
      haptic.error();
      showToast(getErrorMessage(error, 'Could not save that'), 4500);
    } finally {
      setIsSaving(false);
    }
  };

  const code = () => shareCode({ name: shownName, icon: shownIcon, persona });

  const copyCode = async () => {
    track('zoop_shared', { via: 'code', vibe: persona.vibe });
    const copied = await copyText(`Make your Zoop sound like mine: ${code()}`);
    if (copied) {
      haptic.success();
      showToast('Copied');
    } else {
      showToast('Could not copy that');
    }
  };

  const shareCard = async () => {
    if (Platform.OS === 'web' || !(await Sharing.isAvailableAsync())) {
      await copyCode();
      return;
    }
    try {
      const uri = await captureRef(card, { format: 'png', quality: 1 });
      track('zoop_shared', { via: 'card', vibe: persona.vibe });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your Zoop' });
    } catch (error) {
      showToast(getErrorMessage(error, 'Could not share that'));
    }
  };

  const usePasted = () => {
    const found = readShareCode(pasted);
    if (!found) {
      haptic.error();
      showToast('That code doesn’t look right.');
      return;
    }
    haptic.success();
    track('zoop_code_used', { vibe: found.persona.vibe });
    setDraft(found.persona);
    setBorrowed({ name: found.name, icon: found.icon });
    setIsPasting(false);
    setPasted('');
    showToast('Filled in. Save to keep it.');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader
        title="Your Zoop"
        fallbackHref="/settings"
        right={<Button title="Save" size="small" variant="filled" disabled={!changed} loading={isSaving} analyticsId="zoop.save" onPress={() => void save()} />}
      />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.margin}>
          <View ref={card} collapsable={false} style={styles.card}>
            <ZoopCard
              name={shownName}
              icon={shownIcon}
              photo={shownPhoto}
              persona={persona}
              onPressFace={() => setIsEditingFace(true)}
            />
          </View>
        </View>

        <View style={styles.group}>
          <AppText variant="footnote" weight="600" color="secondary" style={styles.label}>
            HOW IT SOUNDS
          </AppText>
          <View style={styles.chips}>
            {VIBES.map((vibe) => (
              <ChoiceChip
                key={vibe.id}
                label={vibe.label}
                selected={persona.vibe === vibe.id}
                onPress={() => {
                  haptic.selection();
                  change({ vibe: vibe.id });
                }}
              />
            ))}
          </View>
        </View>

        <View style={styles.group}>
          <AppText variant="footnote" weight="600" color="secondary" style={styles.label}>
            HOW MUCH IT SAYS
          </AppText>
          <View style={styles.margin}>
            <SegmentedControl segments={LENGTHS} value={persona.length} onChange={(length) => change({ length })} />
          </View>
        </View>

        <View style={styles.group}>
          <AppText variant="footnote" weight="600" color="secondary" style={styles.label}>
            HUMOUR
          </AppText>
          <View style={styles.margin}>
            <SegmentedControl segments={HUMOURS} value={persona.humour} onChange={(humour) => change({ humour })} />
          </View>
        </View>

        <View style={styles.group}>
          <AppText variant="footnote" weight="600" color="secondary" style={styles.label}>
            IN YOUR OWN WORDS
          </AppText>
          <Card style={styles.margin}>
            <FieldTextInput
              value={persona.note}
              onChangeText={(note) => change({ note })}
              placeholder="Dry, and skip the pep talk. Hinglish is fine."
              maxLength={NOTE_MAX}
              multiline
              accessibilityLabel="How it should sound, in your own words"
            />
          </Card>
          <AppText variant="footnote" color="tertiary" style={styles.footer}>
            This changes how it sounds. What Zoop can do, and what it asks you first, stay the same.
          </AppText>
        </View>

        <ListSection header="Share" style={styles.group}>
          <ListRow title="Share this card" action onPress={() => void shareCard()} />
          <ListRow title="Copy my code" action onPress={() => void copyCode()} />
          <ListRow title="Use a friend’s code" action onPress={() => setIsPasting(true)} />
        </ListSection>
      </ScrollView>

      <EditAgentModal visible={isEditingFace} onClose={() => setIsEditingFace(false)} />
      <BottomSheet
        visible={isPasting}
        onClose={() => setIsPasting(false)}
        title="Use a friend’s code"
        leftAction={{ label: 'Cancel', onPress: () => setIsPasting(false) }}
        rightAction={{ label: 'Use', disabled: !pasted.trim(), onPress: usePasted }}>
        <Card style={styles.margin}>
          <FieldTextInput
            value={pasted}
            onChangeText={setPasted}
            placeholder="zoop1…"
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            accessibilityLabel="Your friend’s code"
          />
        </Card>
        <AppText variant="footnote" color="tertiary" style={styles.footer}>
          It fills in the choices above. Nothing changes until you save.
        </AppText>
      </BottomSheet>
    </SafeAreaView>
  );
}

function ZoopCard({
  name,
  icon,
  photo,
  persona,
  onPressFace,
}: {
  name: string;
  icon: string;
  photo: string | null;
  persona: Persona;
  onPressFace: () => void;
}) {
  const vibe = vibeOf(persona.vibe);
  return (
    <Tile color={vibe.color} size="wide" pattern="confetti" patternSeed={persona.vibe}>
      <ZoopCardBody name={name} icon={icon} photo={photo} persona={persona} onPressFace={onPressFace} />
    </Tile>
  );
}

// A child of the tile, so it can read the tile's ink.
function ZoopCardBody({
  name,
  icon,
  photo,
  persona,
  onPressFace,
}: {
  name: string;
  icon: string;
  photo: string | null;
  persona: Persona;
  onPressFace: () => void;
}) {
  const styles = useStyles();
  const ink = useTileInk();
  const reduceMotion = useReducedMotion();
  const wash = isDarkInk(ink) ? TileWash.onLight : TileWash.onDark;
  const reply = sampleReply(persona);
  const scale = useSharedValue(1);
  const face = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  // A small nod when the manner changes: it answers the choice and then gets out of the way.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (reduceMotion) return;
    scale.set(withSequence(withTiming(1.08, { duration: 120, easing: Motion.easeOut }), withSpring(1, Motion.spring.snapBack)));
  }, [persona.vibe, reduceMotion, scale]);

  return (
    <View style={styles.cardBody}>
      <View style={styles.cardTop}>
        <PressableScale onPress={onPressFace} accessibilityRole="button" accessibilityLabel="Change the name and face">
          <Animated.View style={face}>
            <MascotAvatar size={64} icon={icon} imageUri={photo} />
          </Animated.View>
        </PressableScale>
        <View style={styles.cardName}>
          <TileKicker>My Zoop</TileKicker>
          <TileDisplay variant="title" numberOfLines={1}>
            {name}
          </TileDisplay>
        </View>
      </View>
      <TileDisplay variant="card">{describePersona(persona)}</TileDisplay>
      {persona.note.trim() ? <TileBody>{`“${persona.note.trim()}”`}</TileBody> : null}
      <View style={[styles.asked, continuous, { backgroundColor: wash }]}>
        <AppText variant="footnote" color={ink}>
          I skipped the gym again.
        </AppText>
      </View>
      <Animated.View key={reply} entering={reduceMotion ? undefined : REPLY_IN}>
        <AppText variant="subheadline" weight="600" color={ink}>
          {reply}
        </AppText>
      </Animated.View>
    </View>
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
    card: {
      borderRadius: 24,
      overflow: 'hidden',
    },
    cardBody: {
      gap: 10,
    },
    cardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    cardName: {
      flex: 1,
      minWidth: 0,
    },
    asked: {
      alignSelf: 'flex-end',
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 7,
      marginTop: 4,
    },
    group: {
      marginTop: 20,
    },
    label: {
      marginHorizontal: ScreenMargin + 4,
      marginBottom: 8,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginHorizontal: ScreenMargin,
    },
    footer: {
      marginTop: 8,
      marginHorizontal: ScreenMargin + 4,
    },
  })
);
