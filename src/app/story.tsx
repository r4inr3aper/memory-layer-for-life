/**
 * Your story ('/story', ADR-078): the things the user told Zoop they did, read back as a
 * diary of their days. All of it is their own words; the counts come from the data.
 */

import {
  Book02Icon,
  CheckmarkCircle02Icon,
  Dish02Icon,
  FavouriteIcon,
  Film01Icon,
  Location01Icon,
  MusicNote01Icon,
  RunningShoesIcon,
  SparklesIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native';
import { useQuery } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import React, { useCallback } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Tile, TileBody, TileDisplay, TileKicker } from '@/components/today/Tile';
import { AppText, Button, Card, EmptyState, ScreenHeader } from '@/components/ui';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { useScreenReady } from '@/hooks/useScreenReady';
import { getErrorMessage } from '@/lib/api/client';
import { getStory } from '@/lib/api/story';
import type { Story, StoryMoment } from '@/lib/api/types';
import { dayLabel } from '@/lib/gym';
import { openChatWithPrefill } from '@/lib/navigation';
import { queryKeys } from '@/lib/query';

const ICONS: Record<string, IconSvgElement> = {
  film: Film01Icon,
  food: Dish02Icon,
  move: RunningShoesIcon,
  made: CheckmarkCircle02Icon,
  place: Location01Icon,
  read: Book02Icon,
  music: MusicNote01Icon,
  feeling: FavouriteIcon,
};

function statLine(story: Story): string {
  const parts = [
    `${story.count} ${story.count === 1 ? 'moment' : 'moments'} in 30 days`,
    `${story.days_with_moments} ${story.days_with_moments === 1 ? 'day' : 'days'}`,
  ];
  if (story.people.length) parts.push(`with ${story.people.join(', ')}`);
  return parts.join(' · ');
}

export default function StoryScreen() {
  const styles = useStyles();
  const query = useQuery({ queryKey: queryKeys.story, queryFn: ({ signal }) => getStory(signal) });
  const story = query.data;
  useScreenReady('story', story !== undefined, !query.isFetchedAfterMount);
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch])
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScreenHeader title="Your story" fallbackHref="/(tabs)/chat" />
      {!story ? (
        query.isError ? (
          <EmptyState icon={SparklesIcon} title="Couldn't load your story" message={getErrorMessage(query.error, 'Try again in a moment.')} />
        ) : null
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.margin}>
            <Tile color="rani" size="hero" pattern="confetti" patternSeed="story" accessibilityLabel={story.headline}>
              <TileKicker>Your story</TileKicker>
              <TileDisplay variant="hero">{story.headline}</TileDisplay>
              {story.summary ? <TileBody>{story.summary}</TileBody> : null}
              {story.count > 0 ? <TileBody>{statLine(story)}</TileBody> : null}
            </Tile>
          </View>

          {story.on_this_day ? (
            <View style={styles.margin}>
              <Card style={styles.onThisDay}>
                <AppText variant="footnote" weight="600" color="secondary">
                  {dayLabel(story.on_this_day.day)}, you
                </AppText>
                <AppText variant="headline">{story.on_this_day.title}</AppText>
              </Card>
            </View>
          ) : null}

          {story.days.length === 0 ? (
            <View style={styles.margin}>
              <Card style={styles.empty}>
                <AppText variant="headline">Tell Zoop what you did today</AppText>
                <AppText variant="subheadline" color="secondary">
                  A film, a good meal, something you finished. Say it the way you would to a
                  friend, and it lands here.
                </AppText>
                <Button title="Tell Zoop" variant="tinted" size="medium" analyticsId="story.tell" onPress={() => openChatWithPrefill('Today I ')} />
              </Card>
            </View>
          ) : (
            story.days.map((day) => (
              <View key={day.day} style={styles.day}>
                <AppText variant="footnote" weight="600" color="secondary" style={styles.dayTitle}>
                  {dayLabel(day.day)}
                </AppText>
                <Card style={styles.moments}>
                  {day.moments.map((moment) => (
                    <MomentRow key={moment.id} moment={moment} />
                  ))}
                </Card>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function MomentRow({ moment }: { moment: StoryMoment }) {
  const styles = useStyles();
  const Colors = usePalette();
  // A title that already names them does not need to say it twice.
  const others = moment.people.filter((name) => !moment.title.includes(name));
  return (
    <View style={styles.moment}>
      <View style={styles.glyph}>
        <HugeiconsIcon icon={ICONS[moment.category] ?? SparklesIcon} size={18} color={Colors.tint} strokeWidth={1.8} />
      </View>
      <View style={styles.momentText}>
        <AppText variant="body">{moment.title}</AppText>
        {others.length ? (
          <AppText variant="footnote" color="secondary">
            with {others.join(', ')}
          </AppText>
        ) : null}
      </View>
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
    onThisDay: {
      marginTop: 10,
      gap: 2,
    },
    empty: {
      marginTop: 10,
      gap: 8,
      alignItems: 'flex-start',
    },
    day: {
      marginHorizontal: ScreenMargin,
      marginTop: 16,
    },
    dayTitle: {
      marginLeft: 16,
      marginBottom: 6,
    },
    moments: {
      gap: 12,
    },
    moment: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    glyph: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.quaternaryFill,
    },
    momentText: {
      flex: 1,
      minWidth: 0,
    },
  })
);
