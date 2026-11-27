/**
 * Rehearse Screen ('/rehearse')
 *
 * Practise a hard conversation out loud. The user says what it is about, Zoop plays the other
 * person, and they talk: Zoop speaks, listens, and answers, until the user asks how it went.
 * It runs in its own side chat with the We Need to Talk skill on, so the transcript stays.
 *
 * Speech goes through the phone's own voices. Where listening is not available, the user can
 * still end the rehearsal and read it in the chat.
 */

import { useRouter } from 'expo-router';
import * as Speech from 'expo-speech';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import { Night, Tile } from '@/constants/colors';
import { continuous, ScreenMargin } from '@/constants/theme';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { streamReply } from '@/lib/api/chatStream';
import { getErrorMessage } from '@/lib/api/client';
import { createSideThread } from '@/lib/api/threads';
import { haptic } from '@/lib/haptics';
import { openMoment } from '@/lib/navigation';

const SKILL = 'hardtalk';
const THREAD_TITLE = 'Rehearsal';
const PULSE_MS = 900;
const CIRCLE = 180;
const OPENING =
  'Rehearse this with me out loud. You play the other person and stay in character. Answer ' +
  'as they would, in one or two short spoken sentences, with no formatting and no coaching ' +
  'until I ask for it. Start the conversation. The situation: ';
const WRAP_UP =
  'Stop the role-play. In three short lines: what worked, what did not, and the one thing ' +
  'to say differently.';

type Stage = 'setup' | 'thinking' | 'speaking' | 'listening' | 'failed';

const STAGE_LABELS: Record<Exclude<Stage, 'setup' | 'failed'>, string> = {
  thinking: 'Thinking',
  speaking: 'Their turn',
  listening: 'Your turn',
};

export default function RehearseScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [stage, setStage] = useState<Stage>('setup');
  const [situation, setSituation] = useState('');
  const [line, setLine] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const threadRef = useRef<string | null>(null);
  const heardRef = useRef('');
  const pulse = useSharedValue(0.85);

  const voice = useVoiceInput((transcript) => {
    heardRef.current = transcript;
    setLine(transcript);
  });

  useEffect(() => {
    if (stage === 'setup' || stage === 'failed' || reduced) {
      cancelAnimation(pulse);
      return;
    }
    pulse.set(
      withRepeat(
        withTiming(1, { duration: PULSE_MS, easing: Easing.inOut(Easing.sin) }),
        -1,
        true
      )
    );
  }, [pulse, reduced, stage]);

  useEffect(() => () => void Speech.stop(), []);

  const say = useCallback(
    async (content: string, onReply: (reply: string) => void) => {
      const threadId = threadRef.current;
      if (!threadId) return;
      setStage('thinking');
      try {
        let reply = '';
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        await streamReply(threadId, { content, skill: SKILL, timezone }, (event) => {
          if (event.type === 'text_delta') reply += event.text;
          if (event.type === 'final') reply = event.message.content;
        });
        onReply(reply);
      } catch (error) {
        setProblem(getErrorMessage(error, "Couldn't reach Zoop"));
        setStage('failed');
      }
    },
    []
  );

  const speak = useCallback(
    (reply: string) => {
      setLine(reply);
      setStage('speaking');
      Speech.speak(reply, {
        onDone: () => {
          heardRef.current = '';
          setLine('');
          setStage('listening');
          voice.toggle();
        },
      });
    },
    [voice]
  );

  // When listening ends, what was heard is the user's turn.
  const wasListening = useRef(false);
  useEffect(() => {
    if (wasListening.current && !voice.isListening && stage === 'listening') {
      const heard = heardRef.current.trim();
      if (heard) void say(heard, speak);
    }
    wasListening.current = voice.isListening;
  }, [say, speak, stage, voice.isListening]);

  const start = async () => {
    haptic.light();
    setStage('thinking');
    try {
      const thread = await createSideThread(THREAD_TITLE);
      threadRef.current = thread.id;
      await say(`${OPENING}${situation.trim()}`, speak);
    } catch (error) {
      setProblem(getErrorMessage(error, "Couldn't start the rehearsal"));
      setStage('failed');
    }
  };

  const finish = () => {
    haptic.light();
    void Speech.stop();
    if (voice.isListening) voice.toggle();
    void say(WRAP_UP, () => {
      // The role-play and its feedback stay in their own thread, out of the conversation;
      // the transcript opens read-only, with a way back to the chat.
      if (threadRef.current) openMoment(threadRef.current);
    });
  };

  const circle = useAnimatedStyle(() => ({ transform: [{ scale: pulse.get() }] }));

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top + 16, paddingBottom: Math.max(insets.bottom, 16) + 8 },
      ]}>
      {stage === 'setup' ? (
        <View style={styles.setup}>
          <AppText display="hero" color={Night.label}>
            Rehearse out loud
          </AppText>
          <AppText variant="subheadline" color={Night.secondaryLabel}>
            {"Tell me who it's with and what it's about. I'll play them."}
          </AppText>
          <TextInput
            value={situation}
            onChangeText={setSituation}
            multiline
            autoFocus
            placeholder="Asking my manager for a sabbatical"
            placeholderTextColor={Night.secondaryLabel}
            style={[styles.input, continuous]}
            accessibilityLabel="What the conversation is about"
          />
        </View>
      ) : (
        <>
          <AppText variant="subheadline" color={Night.secondaryLabel} align="center">
            {stage === 'failed' ? problem : STAGE_LABELS[stage]}
          </AppText>
          <View style={styles.middle}>
            <Animated.View style={[styles.circle, circle]} />
          </View>
          <AppText variant="title3" color={Night.label} align="center" style={styles.line}>
            {line}
          </AppText>
        </>
      )}

      <View style={styles.actions}>
        {stage === 'setup' ? (
          <PressableScale
            onPress={() => void start()}
            disabled={!situation.trim()}
            accessibilityRole="button"
            style={[styles.button, styles.primary, continuous, !situation.trim() && styles.dim]}>
            <AppText variant="headline" color={Tile.ink.surface}>
              Start
            </AppText>
          </PressableScale>
        ) : stage === 'failed' ? null : (
          <PressableScale
            onPress={finish}
            accessibilityRole="button"
            style={[styles.button, styles.primary, continuous]}>
            <AppText variant="headline" color={Tile.ink.surface}>
              How did I do?
            </AppText>
          </PressableScale>
        )}
        <PressableScale
          onPress={() => router.back()}
          accessibilityRole="button"
          style={[styles.button, continuous]}>
          <AppText variant="headline" color={Night.label}>
            Close
          </AppText>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Night.background,
    paddingHorizontal: ScreenMargin,
    justifyContent: 'space-between',
  },
  setup: {
    gap: 10,
  },
  input: {
    minHeight: 120,
    marginTop: 12,
    padding: 14,
    borderRadius: 16,
    fontSize: 17,
    color: Night.label,
    backgroundColor: Night.surface,
    textAlignVertical: 'top',
  },
  middle: {
    alignItems: 'center',
    justifyContent: 'center',
    height: CIRCLE,
  },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: CIRCLE / 2,
    backgroundColor: Tile.rani.surface,
  },
  line: {
    minHeight: 100,
  },
  actions: {
    gap: 8,
  },
  button: {
    minHeight: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: {
    backgroundColor: Tile.paper.surface,
  },
  dim: {
    opacity: 0.5,
  },
});
