/**
 * ChatWelcome: what an empty conversation shows. Zoop's face and a line about what it does,
 * then four ways in, as tiles: two skills that start with no typing, and two prompts that
 * land in the message field to be edited and sent. A skill the server no longer offers turns
 * into its prompt.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MascotAvatar } from '@/components/common/MascotAvatar';
import { AppText } from '@/components/ui/AppText';
import { PressableScale } from '@/components/ui/PressableScale';
import { Tile, type TileColor } from '@/constants/colors';
import { continuous } from '@/constants/theme';
import { useAgentProfile } from '@/context/AgentProfileContext';
import { makeStyles } from '@/context/ThemeContext';
import type { Skill } from '@/lib/api/types';
import { haptic } from '@/lib/haptics';
import { track } from '@/lib/analytics';
import { TilePattern, type PatternName } from '@/components/today/TilePattern';

interface WayIn {
  title: string;
  line: string;
  color: TileColor;
  pattern: PatternName;
  /** Turned on, when the catalog has it. */
  skill?: string;
  /** Put in the message field otherwise, or always. */
  prompt: string;
}

const WAYS_IN: WayIn[] = [
  {
    title: 'Get it out of my head',
    line: 'Everything on your mind, sorted',
    color: 'marigold',
    pattern: 'confetti',
    skill: 'dump',
    prompt: "Here's everything on my mind right now: ",
  },
  {
    title: 'Help me decide',
    line: 'A real answer, not a list',
    color: 'lilac',
    pattern: 'rings',
    skill: 'decide',
    prompt: "I'm trying to decide ",
  },
  {
    title: 'Plan my week',
    line: 'What matters, in order',
    color: 'sky',
    pattern: 'grid',
    prompt: "Help me plan this week. Here's what's coming up: ",
  },
  {
    title: 'Surprise me',
    line: 'Something worth knowing',
    color: 'mint',
    pattern: 'stars',
    prompt: 'Tell me something genuinely surprising I probably do not know.',
  },
];

export function ChatWelcome({
  skills,
  onPrefill,
  onSkill,
}: {
  skills: Skill[];
  onPrefill: (text: string) => void;
  onSkill: (slug: string) => void;
}) {
  const styles = useStyles();
  const { profile, customAvatarUri } = useAgentProfile();
  const offered = new Set(skills.map((skill) => skill.slug));

  return (
    <View style={styles.container}>
      <MascotAvatar size={64} icon={profile.icon} imageUri={customAvatarUri} color={profile.color} />
      <AppText display="hero" style={styles.title}>
        {`Hi, I'm ${profile.name}.`}
      </AppText>
      <AppText variant="body" color="secondary" style={styles.line}>
        Tell me what is on your mind. I keep what matters, so you never have to say it twice.
      </AppText>
      <View style={styles.grid}>
        {WAYS_IN.map((way) => {
          const tile = Tile[way.color];
          const useSkill = way.skill !== undefined && offered.has(way.skill);
          return (
            <PressableScale
              key={way.title}
              onPress={() => {
                haptic.selection();
                track('welcome_tile', { which: way.skill ?? way.title, skill: useSkill });
                if (useSkill && way.skill) {
                  onSkill(way.skill);
                } else {
                  onPrefill(way.prompt);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={`${way.title}. ${way.line}`}
              containerStyle={styles.cell}
              style={[styles.tile, continuous, { backgroundColor: tile.surface }]}>
              <TilePattern name={way.pattern} ink={tile.on} seed={way.title} />
              <AppText display="small" color={tile.on}>
                {way.title}
              </AppText>
              <AppText variant="footnote" color={tile.on} style={styles.tileLine}>
                {way.line}
              </AppText>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    container: {
      paddingTop: 28,
      paddingBottom: 12,
      gap: 8,
    },
    title: {
      marginTop: 10,
    },
    line: {
      marginBottom: 14,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    cell: {
      width: '48.5%',
      flexGrow: 1,
    },
    tile: {
      minHeight: 112,
      borderRadius: 22,
      padding: 14,
      justifyContent: 'space-between',
      overflow: 'hidden',
    },
    tileLine: {
      opacity: 0.86,
    },
  })
);
