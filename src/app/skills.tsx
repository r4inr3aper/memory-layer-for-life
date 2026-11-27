/**
 * Skills Screen ('/skills')
 *
 * Every skill in one place, from Settings: what each is for, and a tap opens the chat with
 * it on. Below them, the way to ask for one that does not exist yet.
 *
 * A pushed screen with a large title over inset-grouped sections.
 */

import { SkillRequestSheet } from '@/components/chat/SkillRequestSheet';
import {
  Card,
  EmptyState,
  LargeTitle,
  ListRow,
  ListSection,
  ScreenHeader,
  useScrollY,
} from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { ScreenMargin } from '@/constants/theme';
import { useSkillCatalog } from '@/hooks/useSkills';
import { openChatWithSkill } from '@/lib/navigation';
import { skillGlyph } from '@/lib/skills';
import { AlertCircleIcon } from '@hugeicons/core-free-icons';
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

export default function SkillsScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const insets = useSafeAreaInsets();
  const { scrollY, onScroll } = useScrollY();
  const { skills, error, retry } = useSkillCatalog();
  const [isRequestOpen, setIsRequestOpen] = useState(false);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScreenHeader title="Skills" scrollY={scrollY} />

      <Animated.ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        onScroll={onScroll}
        scrollEventThrottle={16}>
        <LargeTitle
          title="Skills"
          subtitle="Tap one to start. Or type / in any chat to pick one there."
        />

        {skills === null && error ? (
          <Card style={styles.stateCard}>
            <EmptyState
              compact
              icon={AlertCircleIcon}
              title="Couldn't load the skills"
              message={error}
              actionTitle="Try again"
              onAction={retry}
            />
          </Card>
        ) : null}

        {skills === null && !error ? (
          <View style={styles.loading}>
            <ActivityIndicator color={Colors.systemGray} />
          </View>
        ) : null}

        {skills?.length ? (
          <>
            <ListSection>
              {skills.map((skill) => {
                const glyph = skillGlyph(skill.icon);
                return (
                  <ListRow
                    key={skill.slug}
                    icon={glyph.icon}
                    iconColor={glyph.color}
                    title={skill.title}
                    subtitle={skill.tagline}
                    onPress={() => openChatWithSkill(skill.slug)}
                    accessibilityHint="Opens the chat with this skill on"
                  />
                );
              })}
            </ListSection>

            <ListSection footer="Tell us what you wish a skill could do for you.">
              <ListRow title="Request a skill" action onPress={() => setIsRequestOpen(true)} />
            </ListSection>
          </>
        ) : null}
      </Animated.ScrollView>

      <SkillRequestSheet visible={isRequestOpen} onClose={() => setIsRequestOpen(false)} />
    </SafeAreaView>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.groupedBackground,
  },
  scroll: {
    flex: 1,
  },
  loading: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  stateCard: {
    marginHorizontal: ScreenMargin,
  },
}));
