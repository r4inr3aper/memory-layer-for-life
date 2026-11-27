/**
 * A routine's result in the chat (ADR-071). It is a report Zoop filed, not something Zoop
 * said in the conversation, so it looks like one: a coloured band naming the routine and
 * when it ran, the result under it, and a way to the routine itself. A failed run is the
 * other colour and says why.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { HugeiconsIcon } from '@hugeicons/react-native';
import { Alert02Icon, ArrowRight01Icon, RepeatIcon } from '@hugeicons/core-free-icons';

import { ReplyText } from '@/components/chat/ReplyText';
import { TilePattern } from '@/components/today/TilePattern';
import { AppText, PressableScale } from '@/components/ui';
import { Tile } from '@/constants/colors';
import { Radius, continuous } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { routineResultParts } from '@/lib/messageRows';

export function RoutineResult({
  text,
  time,
  streaming = false,
  onLongPress,
  onOpenRoutine,
}: {
  text: string;
  time: string;
  streaming?: boolean;
  onLongPress?: () => void;
  onOpenRoutine: () => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const { failed, title, body } = routineResultParts(text);
  const band = failed ? Tile.chilli : Tile.mint;
  return (
    <PressableScale
      onLongPress={onLongPress}
      delayLongPress={350}
      pressedScale={1}
      containerStyle={styles.touch}
      style={[styles.card, continuous]}>
      <View style={[styles.band, { backgroundColor: band.surface }]}>
        <TilePattern name={failed ? 'stripes' : 'waves'} ink={band.on} seed={title || 'routine'} />
        <HugeiconsIcon icon={failed ? Alert02Icon : RepeatIcon} size={18} color={band.on} strokeWidth={2.2} />
        <View style={styles.bandText}>
          <AppText variant="caption2" weight="700" color={band.on} style={styles.kicker}>
            {failed ? 'ROUTINE FAILED' : 'ROUTINE'}
          </AppText>
          <AppText variant="headline" color={band.on} numberOfLines={2}>
            {title || 'Your routine'}
          </AppText>
        </View>
        <AppText variant="caption1" weight="600" color={band.on}>
          {time}
        </AppText>
      </View>
      {body ? (
        <View style={styles.body}>
          <ReplyText text={body} streaming={streaming} />
        </View>
      ) : null}
      <PressableScale
        onPress={onOpenRoutine}
        accessibilityRole="button"
        accessibilityLabel={`Open the routine ${title}`}
        style={styles.footer}>
        <AppText variant="footnote" weight="600" color="tint">
          Open routine
        </AppText>
        <HugeiconsIcon icon={ArrowRight01Icon} size={14} color={Colors.tint} strokeWidth={2.4} />
      </PressableScale>
    </PressableScale>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    touch: {
      width: '100%',
    },
    card: {
      width: '100%',
      borderRadius: Radius.lg,
      backgroundColor: Colors.chatCard,
      overflow: 'hidden',
    },
    band: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      overflow: 'hidden',
    },
    bandText: {
      flex: 1,
      minWidth: 0,
    },
    kicker: {
      letterSpacing: 0.6,
    },
    body: {
      paddingHorizontal: 14,
      paddingTop: 12,
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      minHeight: 44,
      paddingHorizontal: 14,
    },
  })
);
