/**
 * Welcome ('/welcome'): the first time someone signs in, six pages telling the same story as
 * the store listing, then two that set things up: how Zoop sounds, and a normal week (ADR-081).
 * Skip leaves the story for the setup, because the setup is what makes the first day useful. The colour of each page melts into the next while the words and the
 * picture slide with a little parallax, all driven by the finger. Only opacity and
 * transforms move; with Reduce Motion the pictures stay still and only the colours fade.
 */

import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HugeiconsIcon } from '@hugeicons/react-native';
import { Tick02Icon } from '@hugeicons/core-free-icons';

import { MascotAvatar } from '@/components/common/MascotAvatar';
import { TilePattern, type PatternName } from '@/components/today/TilePattern';
import { AppText, PressableScale } from '@/components/ui';
import { AGENT_ICONS, DEFAULT_AGENT_ICON } from '@/constants/agentIcons';
import { isDarkInk, Tile, TileWash, type TileColor } from '@/constants/colors';
import { Motion, ScreenMargin, continuous } from '@/constants/theme';
import { useAgentProfile } from '@/context/AgentProfileContext';
import { track } from '@/lib/analytics';
import type { PersonaVibe, UsualBlock, WeekdayName } from '@/lib/api/types';
import { pickAvatarImage } from '@/lib/customAvatar';
import { haptic } from '@/lib/haptics';
import { markWelcomeSeen } from '@/lib/onboarding';
import { send } from '@/lib/outbox';
import { DEFAULT_PERSONA, sampleReply, VIBES } from '@/lib/persona';
import { supabase } from '@/lib/supabase';
import { clock12 } from '@/lib/todayBoard';

type Art = 'mascot' | 'today' | 'mind' | 'onit' | 'memory' | 'approve' | 'persona' | 'week';

const PAGES: {
  key: string;
  art: Art;
  color: TileColor;
  pattern: PatternName;
  kicker: string;
  title: string;
  body: string;
}[] = [
  {
    key: 'hi',
    art: 'mascot',
    color: 'indigo',
    pattern: 'stars',
    kicker: 'Hi, I’m Zoop',
    title: 'I keep your life in order, then make it more interesting.',
    body: 'Here is what that looks like.',
  },
  {
    key: 'today',
    art: 'today',
    color: 'marigold',
    pattern: 'sunburst',
    kicker: 'Today',
    title: 'Your day, on one bold screen.',
    body: 'What matters most gets the biggest tile. Ship first, everything else later.',
  },
  {
    key: 'mind',
    art: 'mind',
    color: 'rani',
    pattern: 'confetti',
    kicker: 'Your mind',
    title: 'Everything you tell me, connected.',
    body: 'Ideas, half-thoughts, how things felt. I find what you keep coming back to, and what belongs together.',
  },
  {
    key: 'onit',
    art: 'onit',
    color: 'peacock',
    pattern: 'rings',
    kicker: 'On it',
    title: 'Tell me what you’re waiting on.',
    body: 'An App Store review, a term sheet, a reply from that one investor. I keep looking, and speak up only when something changes.',
  },
  {
    key: 'memory',
    art: 'memory',
    color: 'lilac',
    pattern: 'blobs',
    kicker: 'It remembers',
    title: 'Say it once. I’ll remember.',
    body: 'Your cofounder, your stack, your deadlines. See everything I know, and correct or delete anything.',
  },
  {
    key: 'approve',
    art: 'approve',
    color: 'parrot',
    pattern: 'waves',
    kicker: 'Your call',
    title: 'Nothing goes out without your OK.',
    body: 'I draft, you decide. Before anything is sent or changed, you see exactly what will happen.',
  },
  {
    key: 'yours',
    art: 'persona',
    color: 'peacock',
    pattern: 'rings',
    kicker: 'Make it yours',
    title: 'How should I sound?',
    body: '',
  },
  {
    key: 'week',
    art: 'week',
    color: 'chilli',
    pattern: 'grid',
    kicker: 'Your week',
    title: 'What’s a normal day?',
    body: 'So I know when you’re free. You can change any day later, or just tell me.',
  },
];

const SAMPLE_IN = FadeIn.duration(220);
const ART_HEIGHT = 300;
const DOT = 8;
const DOT_GAP = 8;
const ACTIVE_DOT = 24;

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Measured, not assumed: right after a resize, a fold, or a first paint at zero.
  const window = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  // The web's first render is built ahead of time at width zero, so it waits for the measure.
  const width = Platform.OS === 'web' ? measured : measured || window.width;
  const reduceMotion = useReducedMotion();
  const scrollX = useSharedValue(0);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const [page, setPage] = useState(0);
  const finishing = useRef(false);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollX.set(event.contentOffset.x);
    },
  });
  // JavaScript hears about a page only when the nearest one changes, not on every frame.
  useAnimatedReaction(
    () => (width > 0 ? Math.round(scrollX.get() / width) : 0),
    (nearest, previous) => {
      if (nearest !== previous) scheduleOnRN(setPage, nearest);
    }
  );

  useEffect(() => {
    track('welcome_page', { page: PAGES[page]?.key ?? 'unknown' });
  }, [page]);

  // What the last two pages chose. Kept here so it survives swiping back and forth.
  const { saveProfile, setCustomAvatar } = useAgentProfile();
  const [icon, setIcon] = useState<string>(DEFAULT_AGENT_ICON);
  const [photo, setPhoto] = useState<string | null>(null);
  const [vibe, setVibe] = useState<PersonaVibe>(DEFAULT_PERSONA.vibe);
  const [week, setWeek] = useState<WeekDraft>(FIRST_WEEK);

  const saveChoices = (withWeek: boolean) => {
    if (icon !== DEFAULT_AGENT_ICON) void saveProfile({ icon }).catch(() => undefined);
    if (photo) void setCustomAvatar(photo).catch(() => undefined);
    if (vibe !== DEFAULT_PERSONA.vibe) {
      void send('/me/persona', 'PUT', { ...DEFAULT_PERSONA, vibe }, { collapse: true });
    }
    if (withWeek && week.days.length > 0) {
      void send('/me/usual-week', 'PUT', { blocks: [week] }, { collapse: true });
    }
    track('welcome_set_up', { vibe, week: withWeek && week.days.length > 0, days: week.days.length });
  };

  const finish = async (skipped: boolean) => {
    if (finishing.current) return;
    finishing.current = true;
    if (skipped) haptic.light();
    else haptic.success();
    track('welcome_finished', { skipped, page: PAGES[page]?.key ?? 'unknown' });
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      saveChoices(!skipped);
      await markWelcomeSeen(data.session.user.id);
    }
    router.replace('/(tabs)/chat');
  };

  const next = () => {
    if (page >= PAGES.length - 1) {
      void finish(false);
      return;
    }
    haptic.light();
    scrollRef.current?.scrollTo({ x: (page + 1) * width, animated: !reduceMotion });
  };

  // Skip leaves the story, not the setup: then each setup page can be skipped on its own.
  const skip = () => {
    if (page >= PAGES.length - 1) {
      void finish(true);
      return;
    }
    haptic.light();
    const target = page < FIRST_SETUP ? FIRST_SETUP : page + 1;
    scrollRef.current?.scrollTo({ x: target * width, animated: !reduceMotion });
  };

  const current = PAGES[Math.min(page, PAGES.length - 1)];
  const ink = Tile[current.color].on;
  const isLast = page >= PAGES.length - 1;

  const onRootLayout = (event: LayoutChangeEvent) => setMeasured(event.nativeEvent.layout.width);

  // The pages are laid out by width, and their animations cannot be built without one.
  if (width <= 0) {
    return <View style={styles.root} onLayout={onRootLayout} />;
  }

  return (
    <View style={styles.root} onLayout={onRootLayout}>
      <StatusBar style={ink === Tile.indigo.on ? 'light' : 'dark'} />
      {PAGES.map((item, index) => (
        <Backdrop key={item.key} index={index} width={width} scrollX={scrollX} color={item.color} pattern={item.pattern} />
      ))}

      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={styles.pager}>
        {PAGES.map((item, index) => (
          <Page
            key={item.key}
            index={index}
            width={width}
            scrollX={scrollX}
            topInset={insets.top}
            reduceMotion={reduceMotion}
            page={item}
            setup={
              item.art === 'persona' ? (
                <PersonaSetup
                  ink={Tile[item.color].on}
                  icon={icon}
                  photo={photo}
                  vibe={vibe}
                  onIcon={(key) => {
                    setIcon(key);
                    setPhoto(null);
                  }}
                  onPhoto={setPhoto}
                  onVibe={setVibe}
                />
              ) : item.art === 'week' ? (
                <WeekSetup ink={Tile[item.color].on} week={week} onChange={setWeek} />
              ) : undefined
            }
          />
        ))}
      </Animated.ScrollView>

      <Pressable
        onPress={skip}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={page < FIRST_SETUP ? 'Skip the introduction' : 'Skip this step'}
        style={[styles.skip, { top: insets.top + 8 }]}>
        <AppText variant="subheadline" weight="600" color={ink}>
          Skip
        </AppText>
      </Pressable>

      <View style={[styles.controls, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <Dots scrollX={scrollX} width={width} ink={ink} />
        <PressableScale
          onPress={next}
          accessibilityRole="button"
          accessibilityLabel={isLast ? 'Start using Zoop' : 'Next'}
          style={[styles.next, continuous]}>
          <AppText variant="headline" color={Tile.paper.on}>
            {isLast ? 'Let’s go' : 'Next'}
          </AppText>
        </PressableScale>
      </View>
    </View>
  );
}

/** One page's colour and texture, filling the screen and fading with the swipe. */
function Backdrop({
  index,
  width,
  scrollX,
  color,
  pattern,
}: {
  index: number;
  width: number;
  scrollX: SharedValue<number>;
  color: TileColor;
  pattern: PatternName;
}) {
  // The first colour is the floor under the others, so it never fades away.
  const style = useAnimatedStyle(() => ({
    opacity:
      index === 0
        ? 1
        : interpolate(
            scrollX.get(),
            [(index - 1) * width, index * width, (index + 1) * width],
            [0, 1, 0],
            Extrapolation.CLAMP
          ),
  }));
  const tile = Tile[color];
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: tile.surface }, style]}>
      <TilePattern name={pattern} ink={tile.on} seed={color} />
    </Animated.View>
  );
}

function Page({
  page,
  index,
  width,
  scrollX,
  topInset,
  reduceMotion,
  setup,
}: {
  setup?: React.ReactNode;
  page: (typeof PAGES)[number];
  index: number;
  width: number;
  scrollX: SharedValue<number>;
  topInset: number;
  reduceMotion: boolean;
}) {
  const tile = Tile[page.color];
  const range = [(index - 1) * width, index * width, (index + 1) * width];

  // The first page arrives once; the rest are carried in by the finger.
  const arrived = useSharedValue(index === 0 && !reduceMotion ? 0 : 1);
  useEffect(() => {
    arrived.set(withTiming(1, { duration: 420, easing: Motion.easeOut }));
  }, [arrived]);
  const arrival = useAnimatedStyle(() => ({
    opacity: arrived.get(),
    transform: [{ translateY: (1 - arrived.get()) * 16 }, { scale: 0.95 + arrived.get() * 0.05 }],
  }));

  const artStyle = useAnimatedStyle(() => {
    if (reduceMotion) return { opacity: 1 };
    return {
      opacity: interpolate(scrollX.get(), range, [0, 1, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(scrollX.get(), range, [width * 0.3, 0, -width * 0.3], Extrapolation.CLAMP) },
        { scale: interpolate(scrollX.get(), range, [0.92, 1, 0.92], Extrapolation.CLAMP) },
      ],
    };
  });
  const textStyle = useAnimatedStyle(() => {
    if (reduceMotion) return { opacity: 1 };
    return {
      opacity: interpolate(scrollX.get(), range, [0, 1, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(scrollX.get(), range, [width * 0.12, 0, -width * 0.12], Extrapolation.CLAMP) },
      ],
    };
  });

  return (
    <View style={[styles.page, { width, paddingTop: topInset + 52 }]}>
      <Animated.View style={[styles.column, arrival]}>
        {setup ? null : <Animated.View style={[styles.art, artStyle]}>
          <ArtFor art={page.art} scrollX={scrollX} width={width} index={index} reduceMotion={reduceMotion} ink={tile.on} />
        </Animated.View>}
        <Animated.View style={[styles.words, setup ? styles.setupWords : null, textStyle]}>
          <AppText variant="subheadline" weight="700" color={tile.on} style={styles.kicker}>
            {page.kicker.toUpperCase()}
          </AppText>
          <AppText display="hero" color={tile.on} style={styles.title}>
            {page.title}
          </AppText>
          {page.body ? (
            <AppText variant="body" color={tile.on} style={styles.body}>
              {page.body}
            </AppText>
          ) : null}
        </Animated.View>
        {setup ? <Animated.View style={[styles.setup, textStyle]}>{setup}</Animated.View> : null}
      </Animated.View>
    </View>
  );
}

function ArtFor(props: {
  art: Art;
  scrollX: SharedValue<number>;
  width: number;
  index: number;
  reduceMotion: boolean;
  ink: string;
}) {
  switch (props.art) {
    case 'mascot':
      return <MascotArt reduceMotion={props.reduceMotion} />;
    case 'today':
      return <TodayArt />;
    case 'mind':
      return <MindArt {...props} />;
    case 'onit':
      return <OnItArt reduceMotion={props.reduceMotion} ink={props.ink} />;
    case 'memory':
      return <MemoryArt />;
    case 'approve':
      return <ApproveArt />;
  }
}

/** Zoop, breathing a little. */
function MascotArt({ reduceMotion }: { reduceMotion: boolean }) {
  const bob = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    bob.set(
      withRepeat(
        withSequence(
          withTiming(-8, { duration: 1500, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 1500, easing: Easing.inOut(Easing.sin) })
        ),
        -1
      )
    );
  }, [bob, reduceMotion]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: bob.get() }] }));
  return (
    <Animated.View style={style}>
      <MascotAvatar size={232} />
    </Animated.View>
  );
}

function MiniTile({
  color,
  flex,
  kicker,
  text,
}: {
  color: TileColor;
  flex?: number;
  kicker: string;
  text: string;
}) {
  const tile = Tile[color];
  return (
    <View style={[styles.miniTile, continuous, { backgroundColor: tile.surface }, flex ? { flex } : null]}>
      <TilePattern name="dots" ink={tile.on} seed={kicker} />
      <AppText variant="caption2" weight="700" color={tile.on}>
        {kicker}
      </AppText>
      <AppText display="small" color={tile.on} numberOfLines={3}>
        {text}
      </AppText>
    </View>
  );
}

/** A small Today: the biggest tile is what matters. */
function TodayArt() {
  return (
    <View style={styles.bento}>
      <View style={[styles.bentoHero, continuous]}>
        <AppText variant="caption2" weight="700" color={Tile.ink.on}>
          WHAT MATTERS
        </AppText>
        <AppText display="card" color={Tile.ink.on}>
          Ship v2 before demo day
        </AppText>
      </View>
      <View style={styles.bentoRow}>
        <MiniTile color="sky" flex={1} kicker="10:30" text="Investor call" />
        <MiniTile color="mint" flex={1} kicker="NEXT UP" text="Push the hotfix" />
      </View>
    </View>
  );
}

/** Three thoughts fanned out, as the page arrives. */
function MindArt({
  scrollX,
  width,
  index,
  reduceMotion,
}: {
  scrollX: SharedValue<number>;
  width: number;
  index: number;
  reduceMotion: boolean;
}) {
  const cards: { color: TileColor; kicker: string; text: string; angle: number; x: number }[] = [
    { color: 'marigold', kicker: 'AN IDEA', text: 'A cafe with no Wi-Fi', angle: -13, x: -62 },
    { color: 'sky', kicker: 'A FEELING', text: 'I miss building things', angle: 11, x: 62 },
    { color: 'paper', kicker: 'A QUESTION', text: 'Should I leave this spring?', angle: 0, x: 0 },
  ];
  return (
    <View style={styles.fan}>
      {cards.map((card) => (
        <FanCard key={card.kicker} {...card} scrollX={scrollX} width={width} index={index} reduceMotion={reduceMotion} />
      ))}
    </View>
  );
}

function FanCard({
  color,
  kicker,
  text,
  angle,
  x,
  scrollX,
  width,
  index,
  reduceMotion,
}: {
  color: TileColor;
  kicker: string;
  text: string;
  angle: number;
  x: number;
  scrollX: SharedValue<number>;
  width: number;
  index: number;
  reduceMotion: boolean;
}) {
  const style = useAnimatedStyle(() => {
    const open = reduceMotion
      ? 1
      : interpolate(scrollX.get(), [(index - 1) * width, index * width], [0, 1], Extrapolation.CLAMP);
    return {
      transform: [{ translateX: x * open }, { rotate: `${angle * open}deg` }],
    };
  });
  const tile = Tile[color];
  return (
    <Animated.View style={[styles.fanCard, continuous, { backgroundColor: tile.surface }, style]}>
      <AppText variant="caption2" weight="700" color={tile.on}>
        {kicker}
      </AppText>
      <AppText display="title" color={tile.on}>
        {text}
      </AppText>
    </Animated.View>
  );
}

/** Rings going out from something Zoop is watching. */
function OnItArt({ reduceMotion, ink }: { reduceMotion: boolean; ink: string }) {
  return (
    <View style={styles.radar}>
      {[0, 1, 2].map((ring) => (
        <Ring key={ring} delay={ring * 700} reduceMotion={reduceMotion} ink={ink} />
      ))}
      <View style={[styles.watching, continuous]}>
        <AppText variant="caption2" weight="700" color={Tile.paper.on}>
          STAYING ON
        </AppText>
        <AppText display="title" color={Tile.paper.on}>
          App Store review
        </AppText>
      </View>
    </View>
  );
}

function Ring({ delay, reduceMotion, ink }: { delay: number; reduceMotion: boolean; ink: string }) {
  const grow = useSharedValue(reduceMotion ? 0.7 : 0);
  useEffect(() => {
    if (reduceMotion) return;
    const timer = setTimeout(() => {
      grow.set(withRepeat(withTiming(1, { duration: 2100, easing: Easing.out(Easing.quad) }), -1));
    }, delay);
    return () => clearTimeout(timer);
  }, [grow, delay, reduceMotion]);
  const style = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 0.25 : interpolate(grow.get(), [0, 1], [0.45, 0]),
    transform: [{ scale: interpolate(grow.get(), [0, 1], [0.5, 1.15]) }],
  }));
  return <Animated.View style={[styles.ring, { borderColor: ink }, style]} />;
}

function MemoryArt() {
  const lines: { text: string; color: TileColor; offset: number }[] = [
    { text: 'Cofounder ships at 2 am', color: 'paper', offset: -24 },
    { text: 'Demo day is 12 March', color: 'marigold', offset: 22 },
    { text: 'Tabs, never spaces', color: 'mint', offset: -10 },
    { text: 'Hates Jira', color: 'peach', offset: 30 },
  ];
  return (
    <View style={styles.memories}>
      {lines.map((line) => (
        <View
          key={line.text}
          style={[
            styles.memory,
            continuous,
            { backgroundColor: Tile[line.color].surface, transform: [{ translateX: line.offset }] },
          ]}>
          <AppText variant="subheadline" weight="600" color={Tile[line.color].on}>
            {line.text}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function ApproveArt() {
  return (
    <View style={[styles.approve, continuous]}>
      <AppText variant="caption2" weight="700" color={Tile.paper.on}>
        EMAIL TO YOUR LEAD INVESTOR
      </AppText>
      <AppText display="title" color={Tile.paper.on}>
        Deck attached. Thursday works for a call.
      </AppText>
      <View style={styles.approveRow}>
        <View style={[styles.approveButton, continuous]}>
          <HugeiconsIcon icon={Tick02Icon} size={16} color={Tile.parrot.on} strokeWidth={3} />
          <AppText variant="subheadline" weight="700" color={Tile.parrot.on}>
            Approve
          </AppText>
        </View>
      </View>
    </View>
  );
}

/** The dots, with one longer pill that slides along them under the finger. */
function Dots({ scrollX, width, ink }: { scrollX: SharedValue<number>; width: number; ink: string }) {
  const step = DOT + DOT_GAP;
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: (scrollX.get() / width) * step }],
  }));
  return (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {PAGES.map((item) => (
        <View key={item.key} style={[styles.dot, { backgroundColor: ink }]} />
      ))}
      <Animated.View style={[styles.activeDot, { backgroundColor: ink }, style]} />
    </View>
  );
}

type WeekDraft = UsualBlock;
const WEEKDAYS: WeekdayName[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const ALL_DAYS: { id: WeekdayName; short: string }[] = [
  { id: 'monday', short: 'M' },
  { id: 'tuesday', short: 'T' },
  { id: 'wednesday', short: 'W' },
  { id: 'thursday', short: 'T' },
  { id: 'friday', short: 'F' },
  { id: 'saturday', short: 'S' },
  { id: 'sunday', short: 'S' },
];
const WEEK_NAMES = ['Office', 'College', 'Work', 'Studio'];
const FIRST_WEEK: WeekDraft = { label: 'Office', start: '10:00', end: '17:00', days: WEEKDAYS };
const FIRST_SETUP = PAGES.findIndex((item) => item.art === 'persona');
const FACE = 42;
const STEP_MINUTES = 30;
const DAY_OPENS = 5 * 60;
const DAY_CLOSES = 23 * 60 + 30;

function toMinutes(clock: string): number {
  const [hour, minute] = clock.split(':').map(Number);
  return hour * 60 + minute;
}

function toClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function PageChip({
  label,
  selected,
  ink,
  onPress,
  round = false,
}: {
  label: string;
  selected: boolean;
  ink: string;
  onPress: () => void;
  round?: boolean;
}) {
  const wash = isDarkInk(ink) ? TileWash.onLight : TileWash.onDark;
  return (
    <PressableScale
      onPress={() => {
        haptic.selection();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[
        round ? styles.dayChip : styles.chip,
        continuous,
        { backgroundColor: selected ? Tile.paper.surface : wash },
      ]}>
      <AppText variant="subheadline" weight="600" color={selected ? Tile.paper.on : ink}>
        {label}
      </AppText>
    </PressableScale>
  );
}

function PersonaSetup({
  ink,
  icon,
  photo,
  vibe,
  onIcon,
  onPhoto,
  onVibe,
}: {
  ink: string;
  icon: string;
  photo: string | null;
  vibe: PersonaVibe;
  onIcon: (key: string) => void;
  onPhoto: (uri: string) => void;
  onVibe: (vibe: PersonaVibe) => void;
}) {
  const reduceMotion = useReducedMotion();
  const reply = sampleReply({ ...DEFAULT_PERSONA, vibe });
  const choosePhoto = async () => {
    try {
      const uri = await pickAvatarImage();
      if (uri) {
        haptic.selection();
        onPhoto(uri);
      }
    } catch {
      haptic.error();
    }
  };
  return (
    <View style={styles.setupGroup}>
      <View style={styles.faces}>
        {AGENT_ICONS.slice(0, 5).map((item) => {
          const selected = icon === item.key && !photo;
          return (
            <PressableScale
              key={item.key}
              onPress={() => {
                haptic.selection();
                onIcon(item.key);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${item.label} face`}
              accessibilityState={{ selected }}
              style={[styles.face, { borderColor: selected ? ink : 'transparent' }]}>
              <MascotAvatar size={FACE} icon={item.key} />
            </PressableScale>
          );
        })}
        <PressableScale
          onPress={() => void choosePhoto()}
          accessibilityRole="button"
          accessibilityLabel="Use a photo"
          style={[styles.face, { borderColor: photo ? ink : 'transparent' }]}>
          {photo ? (
            <MascotAvatar size={FACE} imageUri={photo} />
          ) : (
            <View style={[styles.photo, { backgroundColor: isDarkInk(ink) ? TileWash.onLight : TileWash.onDark }]}>
              <AppText variant="caption2" weight="700" color={ink}>
                Photo
              </AppText>
            </View>
          )}
        </PressableScale>
      </View>
      <View style={styles.chips}>
        {VIBES.map((item) => (
          <PageChip key={item.id} label={item.label} selected={vibe === item.id} ink={ink} onPress={() => onVibe(item.id)} />
        ))}
      </View>
      <View style={styles.sample}>
        <AppText variant="footnote" color={ink} style={styles.sampleAsked}>
          “I skipped the gym again.”
        </AppText>
        <Animated.View key={reply} entering={reduceMotion ? undefined : SAMPLE_IN}>
          <AppText variant="headline" color={ink}>
            {reply}
          </AppText>
        </Animated.View>
      </View>
    </View>
  );
}

function TimeStepper({
  label,
  value,
  ink,
  onChange,
}: {
  label: string;
  value: number;
  ink: string;
  onChange: (minutes: number) => void;
}) {
  const wash = isDarkInk(ink) ? TileWash.onLight : TileWash.onDark;
  const step = (by: number) => {
    const next = value + by;
    if (next < DAY_OPENS || next > DAY_CLOSES) return;
    haptic.selection();
    onChange(next);
  };
  return (
    <View style={styles.stepper}>
      <AppText variant="footnote" weight="600" color={ink} style={styles.stepperLabel}>
        {label}
      </AppText>
      <View style={styles.stepperRow}>
        <PressableScale onPress={() => step(-STEP_MINUTES)} accessibilityRole="button" accessibilityLabel={`${label} earlier`} style={[styles.stepButton, { backgroundColor: wash }]}>
          <AppText variant="title3" weight="600" color={ink}>
            −
          </AppText>
        </PressableScale>
        <AppText variant="headline" color={ink} style={styles.stepValue}>
          {clock12(value)}
        </AppText>
        <PressableScale onPress={() => step(STEP_MINUTES)} accessibilityRole="button" accessibilityLabel={`${label} later`} style={[styles.stepButton, { backgroundColor: wash }]}>
          <AppText variant="title3" weight="600" color={ink}>
            +
          </AppText>
        </PressableScale>
      </View>
    </View>
  );
}

function WeekSetup({ ink, week, onChange }: { ink: string; week: WeekDraft; onChange: (week: WeekDraft) => void }) {
  const start = toMinutes(week.start);
  const end = toMinutes(week.end);
  return (
    <View style={styles.setupGroup}>
      <View style={styles.chips}>
        {WEEK_NAMES.map((name) => (
          <PageChip key={name} label={name} selected={week.label === name} ink={ink} onPress={() => onChange({ ...week, label: name })} />
        ))}
      </View>
      <View style={styles.steppers}>
        <TimeStepper
          label="From"
          value={start}
          ink={ink}
          onChange={(minutes) =>
            onChange({
              ...week,
              start: toClock(minutes),
              end: minutes >= end ? toClock(Math.min(minutes + STEP_MINUTES * 2, DAY_CLOSES + STEP_MINUTES)) : week.end,
            })
          }
        />
        <TimeStepper
          label="To"
          value={end}
          ink={ink}
          onChange={(minutes) => {
            if (minutes > start) onChange({ ...week, end: toClock(minutes) });
          }}
        />
      </View>
      <View style={styles.days}>
        {ALL_DAYS.map((day) => (
          <PageChip
            key={day.id}
            round
            label={day.short}
            selected={week.days.includes(day.id)}
            ink={ink}
            onPress={() =>
              onChange({
                ...week,
                days: week.days.includes(day.id) ? week.days.filter((item) => item !== day.id) : [...week.days, day.id],
              })
            }
          />
        ))}
      </View>
      <AppText variant="footnote" color={ink} style={styles.weekHint}>
        Add the commute, gym, and the rest in Today, or just tell me.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  setupWords: {
    marginTop: 8,
  },
  setup: {
    marginTop: 18,
  },
  setupGroup: {
    gap: 16,
  },
  faces: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  face: {
    padding: 2,
    borderRadius: 26,
    borderWidth: 2,
  },
  photo: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayChip: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sample: {
    gap: 4,
  },
  sampleAsked: {
    opacity: 0.8,
  },
  steppers: {
    gap: 10,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperLabel: {
    width: 52,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    minWidth: 92,
    textAlign: 'center',
  },
  days: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  weekHint: {
    opacity: 0.85,
  },
  root: {
    flex: 1,
    backgroundColor: Tile.indigo.surface,
  },
  pager: {
    flex: 1,
  },
  page: {
    paddingHorizontal: ScreenMargin + 8,
    alignItems: 'center',
  },
  column: {
    flex: 1,
    width: '100%',
    maxWidth: 460,
  },
  art: {
    height: ART_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  words: {
    marginTop: 20,
    gap: 8,
  },
  kicker: {
    letterSpacing: 1,
    opacity: 0.85,
  },
  title: {
    marginBottom: 2,
  },
  body: {
    opacity: 0.92,
  },
  skip: {
    position: 'absolute',
    right: ScreenMargin + 4,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: ScreenMargin + 8,
    paddingTop: 8,
  },
  next: {
    minWidth: 124,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    backgroundColor: Tile.paper.surface,
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: DOT_GAP,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    opacity: 0.3,
  },
  activeDot: {
    position: 'absolute',
    left: -(ACTIVE_DOT - DOT) / 2,
    width: ACTIVE_DOT,
    height: DOT,
    borderRadius: DOT / 2,
  },
  bento: {
    width: '100%',
    maxWidth: 320,
    gap: 8,
  },
  bentoHero: {
    minHeight: 148,
    borderRadius: 24,
    padding: 16,
    justifyContent: 'space-between',
    backgroundColor: Tile.ink.surface,
  },
  bentoRow: {
    flexDirection: 'row',
    gap: 8,
  },
  miniTile: {
    minHeight: 112,
    borderRadius: 20,
    padding: 12,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  fan: {
    width: '100%',
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fanCard: {
    position: 'absolute',
    width: 164,
    height: 226,
    borderRadius: 22,
    padding: 14,
    justifyContent: 'space-between',
  },
  radar: {
    width: 280,
    height: 280,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    borderWidth: 2,
  },
  watching: {
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 2,
    backgroundColor: Tile.paper.surface,
  },
  memories: {
    width: '100%',
    alignItems: 'center',
    gap: 10,
  },
  memory: {
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  approve: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 24,
    padding: 18,
    gap: 10,
    backgroundColor: Tile.paper.surface,
  },
  approveRow: {
    flexDirection: 'row',
    marginTop: 8,
  },
  approveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 16,
    paddingHorizontal: 16,
    height: 44,
    backgroundColor: Tile.parrot.surface,
  },
});
