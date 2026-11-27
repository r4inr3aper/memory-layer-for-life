/**
 * Your Mind Tab ('/(tabs)/mind'): the middle of the app, and the reason to come to it
 * (ADR-080). Today runs the day; this is where what you have said comes back to you.
 *
 * Three views behind one control: Patterns (what it adds up to), Thoughts (all of it, by
 * kind), and Feelings (how things have felt, and your story).
 *
 * People tell Zoop ideas, views, decisions, plans, and the questions they keep turning
 * over, in passing, for weeks. This screen reads them together: a sky of the themes they keep
 * coming back to, the shape of their thinking in one line, their best line in their own
 * words, where a view moved, two ideas that belong together, the one idea ready for a first
 * step, and what is still open. Each part can be acted on: a thought opens its own page,
 * where it can be said better, turned into a step, or put away (ADR-081). The sky and the
 * step are the colour here; everything else is a plain list, so it can be read.
 *
 * The server checked every line against the thoughts it cites, and the counts are the data's
 * own. Opening the screen reads the stored map; when the thoughts have changed it asks for a
 * new one, which the server throttles.
 */

import { useFocusEffect, useRouter } from 'expo-router';
import { AlertCircleIcon } from '@hugeicons/core-free-icons';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Constellation } from '@/components/mind/Constellation';
import {
  Tile,
  TileBody,
  TileChip,
  TileChips,
  TileDisplay,
  TileKicker,
  useTileInk,
} from '@/components/today/Tile';
import { AppText, Card, EmptyState, ListRow, ListSection, PressableScale, SegmentedControl } from '@/components/ui';
import { isDarkInk, TileWash } from '@/constants/colors';
import { continuous, ScreenMargin } from '@/constants/theme';
import { showToast } from '@/context/ToastContext';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { useRequireSession } from '@/hooks/useRequireSession';
import { getErrorMessage, isAbortError } from '@/lib/api/client';
import { track } from '@/lib/analytics';
import { queryClient, queryKeys } from '@/lib/query';
import { useQuery } from '@tanstack/react-query';
import { useScreenReady } from '@/hooks/useScreenReady';
import { getMind, getThoughts, refreshMind } from '@/lib/api/mind';
import type { MindPointer, MindThought, MindThoughts } from '@/lib/api/types';
import { formatRelativeTime } from '@/lib/formatTime';
import { haptic } from '@/lib/haptics';
import {
  hasMap,
  kindLabel,
  readLabel,
  stepPrompt,
} from '@/lib/mind';
import { openChatWithPrefill } from '@/lib/navigation';

const COULD_NOT_LOAD = "Couldn't open your mind";
type View_ = 'patterns' | 'thoughts' | 'feelings';
const VIEWS: { value: View_; label: string }[] = [
  { value: 'patterns', label: 'Patterns' },
  { value: 'thoughts', label: 'Thoughts' },
  { value: 'feelings', label: 'Feelings' },
];
const FILTERS: { id: string; label: string; kinds: string[] | null }[] = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'ideas', label: 'Ideas', kinds: ['idea'] },
  { id: 'decisions', label: 'Decisions', kinds: ['decision'] },
  { id: 'plans', label: 'Plans', kinds: ['plan', 'intention', 'goal', 'project'] },
  { id: 'questions', label: 'Questions', kinds: ['open_loop'] },
  { id: 'notes', label: 'Notes', kinds: ['note', 'preference'] },
];
// The sky sits inside an ink tile, inside the screen margins.
const SKY_INSET = ScreenMargin * 2 + 28;

export default function MindScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();
  const hasSession = useRequireSession();
  const { width } = useWindowDimensions();
  // The last map opens at once from the saved cache (shared with the tile in Settings).
  const query = useQuery({
    queryKey: queryKeys.mind,
    queryFn: ({ signal }) => getMind(signal),
    enabled: hasSession,
  });
  const map = query.data ?? null;
  const error = query.error && !map ? getErrorMessage(query.error, COULD_NOT_LOAD) : null;
  const [isReading, setIsReading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selected, setSelected] = useState(0);
  const [view, setView] = useState<View_>('patterns');
  const thoughts = useQuery({
    queryKey: queryKeys.mindThoughts,
    queryFn: ({ signal }) => getThoughts(signal),
    enabled: hasSession,
  });
  useScreenReady('mind', map !== null, !query.isFetchedAfterMount);

  const read = useCallback(async (signal?: AbortSignal) => {
    setIsReading(true);
    const startedAt = Date.now();
    try {
      const fresh = await refreshMind(signal);
      queryClient.setQueryData(queryKeys.mind, fresh);
      track('mind_read', { ok: true, ms: Date.now() - startedAt, themes: fresh.themes.length });
    } catch (readError) {
      if (isAbortError(readError, signal)) return;
      track('mind_read', { ok: false, ms: Date.now() - startedAt });
      showToast(getErrorMessage(readError, 'Could not read your thoughts right now'));
    } finally {
      if (!signal?.aborted) setIsReading(false);
    }
  }, []);

  const { refetch } = query;
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const result = await refetch();
      const stored = result.data;
      // Something new was said since the last reading: read again. The server keeps this
      // cheap, so it happens at most every half hour however often the screen opens.
      if (stored && stored.enough && (stored.stale || !hasMap(stored))) await read(signal);
    },
    [read, refetch]
  );

  useFocusEffect(
    useCallback(() => {
      if (!hasSession) return;
      const controller = new AbortController();
      void load(controller.signal);
      return () => controller.abort();
    }, [hasSession, load])
  );

  const openThought = (thought: MindThought) =>
    router.push({ pathname: '/thought/[id]', params: { id: thought.id } });
  const theme = map?.themes[selected] ?? map?.themes[0];
  const readAt = map ? readLabel(map.updated_at, new Date()) : null;

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true);
              void load().finally(() => setIsRefreshing(false));
            }}
            tintColor={Colors.systemGray}
          />
        }>
        <View style={styles.header}>
          <AppText variant="footnote" color="secondary">
            {map
              ? [`${map.thought_count} ${map.thought_count === 1 ? 'thought' : 'thoughts'}`, readAt]
                  .filter(Boolean)
                  .join(' · ')
              : ' '}
          </AppText>
          <AppText display="hero">Your mind</AppText>
          <AppText variant="subheadline" color="secondary">
            What you think, want, and wonder, read together.
          </AppText>
        </View>

        <View style={styles.control}>
          <SegmentedControl
            segments={VIEWS}
            value={view}
            onChange={(next) => {
              track('mind_view', { view: next });
              setView(next);
            }}
          />
        </View>

        {view === 'thoughts' ? (
          <ThoughtsView data={thoughts.data} onOpen={openThought} />
        ) : view === 'feelings' ? (
          <FeelingsView data={thoughts.data} onOpen={openThought} />
        ) : error ? (
          <Card style={styles.margin}>
            <EmptyState
              compact
              icon={AlertCircleIcon}
              title={COULD_NOT_LOAD}
              message={error !== COULD_NOT_LOAD ? error : undefined}
              actionTitle="Try again"
              onAction={() => void load()}
            />
          </Card>
        ) : !map ? (
          <ActivityIndicator style={styles.spinner} color={Colors.systemGray} />
        ) : !map.enough ? (
          <Growing count={map.thought_count} />
        ) : !hasMap(map) ? (
          <View style={styles.margin}>
            <Tile color="ink" size="hero" style={styles.reading} pattern="stars">
              {isReading ? <ActivityIndicator color={Colors.white} /> : null}
              <TileDisplay variant="title">
                {isReading ? 'Reading your thoughts together…' : 'Nothing holds together yet'}
              </TileDisplay>
              <TileBody>
                {isReading
                  ? 'Looking for what you keep coming back to. This takes a few seconds.'
                  : 'Keep telling Zoop what you think. This fills in as patterns appear.'}
              </TileBody>
              {!isReading ? (
                <TileChips>
                  <TileChip solid title="Read again" onPress={() => void read()} />
                </TileChips>
              ) : null}
            </Tile>
          </View>
        ) : (
          <View style={styles.sections}>
            {/* The sky, with the picked theme named under it */}
            <View style={styles.margin}>
              <Tile color="ink" size="calm" style={styles.skyTile}>
                <TileKicker>
                  {isReading ? 'Reading again…' : `${map.themes.length} things you keep coming back to`}
                </TileKicker>
                {map.portrait ? <TileDisplay variant="title">{map.portrait}</TileDisplay> : null}
                {map.themes.length ? (
                  <Constellation
                    map={map}
                    width={width - SKY_INSET}
                    selected={selected}
                    onSelect={(index) => {
                      haptic.selection();
                      setSelected(index);
                    }}
                  />
                ) : null}
                {theme ? (
                  <View style={styles.skyCaption}>
                    <TileDisplay variant="title">{theme.name}</TileDisplay>
                    <TileBody>{theme.line}</TileBody>
                    <ThoughtChips thoughts={theme.thoughts} onOpen={openThought} />
                  </View>
                ) : null}
                {map.themes.length ? (
                  <TileChips>
                    <TileChip solid title="Open full map" analyticsId="mind_full_map" onPress={() => router.push('/mind-map')} />
                  </TileChips>
                ) : null}
              </Tile>
            </View>

            {map.next_step ? <NextStep step={map.next_step} onOpen={openThought} /> : null}

            {map.quote ? (
              <View style={styles.margin}>
                <Tile
                  color="marigold"
                  size="wide"
                  pattern="blobs"
                  onPress={() => map.quote && openThought(map.quote.thought)}
                  accessibilityHint="Opens this thought">
                  <TileKicker>In your words</TileKicker>
                  <TileDisplay variant="card">{`\u201c${map.quote.text}\u201d`}</TileDisplay>
                  <TileBody>{`You said this ${formatRelativeTime(map.quote.thought.created_at)}`}</TileBody>
                </Tile>
              </View>
            ) : null}

            <Revisit thoughts={thoughts.data?.revisit ?? []} onOpen={openThought} />

            {map.shifts.length ? (
              <ListSection header="How your thinking moved" style={styles.quiet}>
                {map.shifts.map((shift) => (
                  <ListRow
                    key={`${shift.before.id}-${shift.after.id}`}
                    title={shift.line}
                    numberOfLines={3}
                    subtitle={`From: ${shift.before.title}`}
                    subtitleLines={2}
                    accessory="chevron"
                    onPress={() => openThought(shift.after)}
                  />
                ))}
              </ListSection>
            ) : null}

            {map.links.length ? (
              <ListSection header="These belong together" style={styles.quiet}>
                {map.links.map((link) => (
                  <ListRow
                    key={`${link.first.id}-${link.second.id}`}
                    title={link.why}
                    numberOfLines={3}
                    subtitle={`${link.first.title} + ${link.second.title}`}
                    subtitleLines={2}
                    accessory="chevron"
                    onPress={() => openThought(link.first)}
                  />
                ))}
              </ListSection>
            ) : null}

            {map.questions.length ? (
              <ListSection header="Still open" style={styles.quiet}>
                {map.questions.map((question) => (
                  <ListRow
                    key={question.thought.id}
                    title={question.text}
                    numberOfLines={3}
                    accessory="chevron"
                    onPress={() => openThought(question.thought)}
                  />
                ))}
              </ListSection>
            ) : null}
          </View>
        )}

        {view === 'patterns' ? (
          <AppText variant="footnote" color="tertiary" style={styles.footnote}>
            Read from your own words. Every line here points at something you said; tap one
            to do something with it. Anything you marked private is never read.
          </AppText>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Revisit({
  thoughts,
  onOpen,
}: {
  thoughts: MindThought[];
  onOpen: (thought: MindThought) => void;
}) {
  const styles = useStyles();
  if (thoughts.length === 0) return null;
  return (
    <ListSection header="Come back to this" style={styles.quiet}>
      {thoughts.map((thought) => (
        <ListRow
          key={thought.id}
          title={thought.title}
          numberOfLines={3}
          subtitle={`${kindLabel(thought.kind)} · ${formatRelativeTime(thought.created_at)}`}
          accessory="chevron"
          onPress={() => onOpen(thought)}
        />
      ))}
    </ListSection>
  );
}

function ThoughtsView({
  data,
  onOpen,
}: {
  data: MindThoughts | undefined;
  onOpen: (thought: MindThought) => void;
}) {
  const styles = useStyles();
  const [filter, setFilter] = useState('all');
  const kinds = FILTERS.find((item) => item.id === filter)?.kinds ?? null;
  const shown = (data?.thoughts ?? []).filter((item) => !kinds || kinds.includes(item.kind));
  return (
    <>
      <View style={styles.filters}>
        {FILTERS.map((item) => (
          <PressableScale
            key={item.id}
            onPress={() => {
              haptic.selection();
              setFilter(item.id);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === item.id }}
            style={[styles.filter, filter === item.id && styles.filterOn, continuous]}>
            <AppText variant="footnote" weight="600" color={filter === item.id ? 'inverse' : 'primary'}>
              {item.label}
            </AppText>
          </PressableScale>
        ))}
      </View>
      {data && shown.length === 0 ? (
        <AppText variant="subheadline" color="secondary" style={styles.footnote}>
          Nothing here yet. Tell Zoop what you think, and it lands here.
        </AppText>
      ) : (
        <ListSection>
          {shown.map((thought) => (
            <ListRow
              key={thought.id}
              title={thought.title}
              numberOfLines={3}
              subtitle={`${kindLabel(thought.kind)} · ${formatRelativeTime(thought.created_at)}`}
              onPress={() => onOpen(thought)}
            />
          ))}
        </ListSection>
      )}
    </>
  );
}

function FeelingsView({
  data,
  onOpen,
}: {
  data: MindThoughts | undefined;
  onOpen: (thought: MindThought) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  return (
    <>
      <View style={styles.margin}>
        <Tile
          color="rani"
          size="wide"
          pattern="confetti"
          patternSeed="your-story"
          analyticsId="mind.story"
          onPress={() => router.push('/story')}
          accessibilityLabel="Your story">
          <TileKicker>Your story</TileKicker>
          <TileDisplay variant="title">The things you did, as a diary of your days.</TileDisplay>
        </Tile>
      </View>
      {data && data.feelings.length === 0 ? (
        <AppText variant="subheadline" color="secondary" style={styles.footnote}>
          Tell Zoop how something made you feel, and it stays here.
        </AppText>
      ) : (
        <ListSection header="How things have felt" style={styles.feelings}>
          {(data?.feelings ?? []).map((thought) => (
            <ListRow
              key={thought.id}
              title={thought.title}
              numberOfLines={4}
              subtitle={formatRelativeTime(thought.created_at)}
              onPress={() => onOpen(thought)}
            />
          ))}
        </ListSection>
      )}
      {data && data.private_feelings > 0 ? (
        <ListSection footer="Kept out of everything Zoop reads together, and off this screen.">
          <ListRow
            title={`${data.private_feelings} private`}
            onPress={() => router.push('/memories')}
          />
        </ListSection>
      ) : null}
    </>
  );
}

function Growing({ count }: { count: number }) {
  const styles = useStyles();
  return (
    <View style={styles.margin}>
      <Tile color="ink" size="hero" pattern="stars">
        <TileKicker>Filling in</TileKicker>
        <TileDisplay variant="card">Your mind fills in as you talk.</TileDisplay>
        <TileBody>
          {count
            ? `${count} so far. Tell Zoop a few more ideas, views, or plans, and the patterns start to show.`
            : 'Tell Zoop an idea, a view, or a plan. Once there are a few, the patterns start to show.'}
        </TileBody>
        <Progress count={count} />
      </Tile>
    </View>
  );
}

/** Six marks, one lit for each thought so far: how close the map is to appearing. */
function Progress({ count }: { count: number }) {
  const styles = useStyles();
  const ink = useTileInk();
  return (
    <View style={styles.dots} accessibilityElementsHidden>
      {Array.from({ length: 6 }, (_, index) => (
        <View
          key={index}
          style={[styles.dot, { backgroundColor: index < count ? ink : TileWash.onDark }]}
        />
      ))}
    </View>
  );
}

function ThoughtChips({
  thoughts,
  onOpen,
}: {
  thoughts: MindThought[];
  onOpen: (thought: MindThought) => void;
}) {
  const styles = useStyles();
  const ink = useTileInk();
  const wash = isDarkInk(ink) ? TileWash.onLight : TileWash.onDark;
  return (
    <View style={styles.thoughts}>
      {thoughts.map((thought) => (
        <PressableScale
          key={thought.id}
          onPress={() => onOpen(thought)}
          accessibilityRole="button"
          accessibilityLabel={`${kindLabel(thought.kind)}: ${thought.title}`}
          accessibilityHint="Opens this thought"
          style={[styles.thought, continuous, { backgroundColor: wash }]}>
          <AppText variant="caption2" weight="700" color={ink} style={styles.thoughtKind}>
            {kindLabel(thought.kind).toUpperCase()}
          </AppText>
          <AppText variant="footnote" weight="600" color={ink} numberOfLines={2}>
            {thought.title}
          </AppText>
        </PressableScale>
      ))}
    </View>
  );
}

function NextStep({ step, onOpen }: { step: MindPointer; onOpen: (thought: MindThought) => void }) {
  const styles = useStyles();
  return (
    <View style={styles.margin}>
      <Tile color="parrot" size="wide" pattern="sunburst">
        <TileKicker>{`Ready for a first step · ${kindLabel(step.thought.kind)}`}</TileKicker>
        <TileDisplay variant="card">{step.thought.title}</TileDisplay>
        <TileBody>{step.text}</TileBody>
        <TileChips>
          <TileChip solid title="Start in chat" onPress={() => openChatWithPrefill(stepPrompt(step))} />
          <TileChip title="Open it" onPress={() => onOpen(step.thought)} />
        </TileChips>
      </Tile>
    </View>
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
      paddingBottom: 40,
    },
    header: {
      paddingHorizontal: ScreenMargin,
      paddingTop: 4,
      paddingBottom: 12,
      gap: 4,
    },
    control: {
      marginHorizontal: ScreenMargin,
      marginBottom: 12,
    },
    filters: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginHorizontal: ScreenMargin,
      marginBottom: 4,
    },
    filter: {
      minHeight: 36,
      paddingHorizontal: 14,
      borderRadius: 18,
      justifyContent: 'center',
      backgroundColor: Colors.secondaryGroupedBackground,
    },
    filterOn: {
      backgroundColor: Colors.tint,
    },
    feelings: {
      marginTop: 12,
    },
    margin: {
      marginHorizontal: ScreenMargin,
    },
    sections: {
      gap: 10,
    },
    quiet: {
      marginTop: 8,
    },
    spinner: {
      marginTop: 48,
    },
    reading: {
      justifyContent: 'center',
      gap: 8,
    },
    skyTile: {
      minHeight: 0,
    },
    skyCaption: {
      marginTop: 4,
      gap: 2,
    },
    thoughts: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 10,
    },
    thought: {
      maxWidth: '100%',
      borderRadius: 14,
      paddingHorizontal: 10,
      paddingVertical: 7,
      gap: 1,
    },
    thoughtKind: {
      opacity: 0.72,
      letterSpacing: 0.4,
    },
    dots: {
      flexDirection: 'row',
      gap: 6,
      marginTop: 12,
    },
    dot: {
      width: 22,
      height: 6,
      borderRadius: 3,
    },
    footnote: {
      marginTop: 18,
      marginHorizontal: ScreenMargin + 4,
    },
  })
);
