/**
 * DayRibbon: the whole day as a strip, and where you stand in it: "Free until 5 pm". Drag
 * along it to walk through the day, with a light tick as each block passes and a line saying
 * what happens there, or tap a part to keep it open. It is built from the usual week and today's calendar.
 */

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { AppText } from '@/components/ui/AppText';
import { isDarkInk, Tile as Tiles, TileWash } from '@/constants/colors';
import { continuous, ScreenMargin } from '@/constants/theme';
import { usePagerLock } from '@/context/PagerLock';
import { getUsualWeek } from '@/lib/api/usualWeek';
import type { TodayCards, UsualWeek, WeekdayName } from '@/lib/api/types';
import { track } from '@/lib/analytics';
import { isoDate } from '@/lib/life';
import { openChatWithPrefill } from '@/lib/navigation';
import { send } from '@/lib/outbox';
import { haptic } from '@/lib/haptics';
import { queryClient, queryKeys } from '@/lib/query';
import { buildRibbon, ribbonHeadline, type RibbonSlot, slotDetail, slotLabel } from '@/lib/todayBoard';
import { DayEditSheet, type DayBlockDraft } from './DayEditSheet';
import { Tile, TileChip, TileChips, TileDisplay, TileKicker, useTileInk } from './Tile';

const STRIP_HEIGHT = 34;
const THUMB_WIDTH = 4;
const WEEKDAY_NAMES: WeekdayName[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function slotAt(slots: RibbonSlot[], ratio: number): number {
  const first = slots[0].start;
  const last = slots[slots.length - 1].end;
  const minute = first + ratio * (last - first);
  const index = slots.findIndex((slot) => minute < slot.end);
  return index === -1 ? slots.length - 1 : index;
}

function Strip({ slots, nowMinutes }: { slots: RibbonSlot[]; nowMinutes: number }) {
  const ink = useTileInk();
  const pagerLock = usePagerLock();
  const first = slots[0].start;
  const last = slots[slots.length - 1].end;
  const clamped = Math.min(1, Math.max(0, (nowMinutes - first) / (last - first)));
  // While a finger is on it, the block under the finger; otherwise now.
  const [scrubbed, setScrubbed] = useState<number | null>(null);
  // Tapped, it stays open: a look at one part of the day rather than a slide along it.
  const [picked, setPicked] = useState<number | null>(null);
  const open = picked !== null && picked < slots.length ? picked : null;
  const current = scrubbed ?? open ?? slotAt(slots, clamped);
  const width = useSharedValue(0);
  const ratio = useSharedValue(clamped);

  // The marker sits on the open part, or on now. A new minute or a new plan moves it.
  useEffect(() => {
    if (open === null) {
      ratio.set(clamped);
      return;
    }
    const part = slots[open];
    ratio.set(((part.start + part.end) / 2 - first) / (last - first));
  }, [clamped, ratio, open, slots, first, last]);

  const tap = (x: number) => {
    const value = Math.min(1, Math.max(0, x / Math.max(1, width.get())));
    const next = slotAt(slots, value);
    haptic.selection();
    if (next === open) {
      setPicked(null);
      return;
    }
    track('ribbon_slot_opened', { free: !slots[next].title });
    setPicked(next);
  };

  const select = useCallback(
    (value: number) => {
      const next = slotAt(slots, value);
      setScrubbed((previous) => {
        if (previous !== next) haptic.selection();
        return next;
      });
    },
    [slots]
  );

  // Letting go comes back to now: the strip is for a look ahead.
  const release = useCallback(() => {
    setScrubbed(null);
    setPicked(null);
  }, []);

  const place = (x: number) => {
    'worklet';
    const value = Math.min(1, Math.max(0, x / Math.max(1, width.get())));
    ratio.set(value);
    scheduleOnRN(select, value);
  };

  const pan = usePanGesture({
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onActivate: (event) => {
      'worklet';
      place(event.x);
    },
    onUpdate: (event) => {
      'worklet';
      place(event.x);
    },
    onDeactivate: () => {
      'worklet';
      ratio.set(clamped);
      scheduleOnRN(release);
    },
  });

  const thumb = useAnimatedStyle(() => ({
    transform: [{ translateX: ratio.get() * Math.max(0, width.get() - THUMB_WIDTH) }],
  }));

  const onLayout = (event: LayoutChangeEvent) => width.set(event.nativeEvent.layout.width);
  const free = isDarkInk(ink) ? TileWash.onLight : TileWash.onDark;
  const slot = slots[Math.min(current, slots.length - 1)];
  const label = slotLabel(slot);

  return (
    <View {...pagerLock} style={styles.stripArea} accessibilityRole="adjustable" accessibilityLabel={label}>
      <GestureDetector gesture={pan}>
        <Pressable
          style={styles.strip}
          onLayout={onLayout}
          onPress={(event) => tap(event.nativeEvent.locationX)}
          accessibilityRole="button"
          accessibilityLabel={`${label}. Tap a part of the day to see what it is.`}>
          <View pointerEvents="none" style={styles.blocks}>
            {slots.map((item) => (
              <View
                key={item.start}
                style={[
                  styles.block,
                  continuous,
                  { flex: item.end - item.start, backgroundColor: item.title ? Tiles.marigold.surface : free },
                ]}
              />
            ))}
          </View>
          <Animated.View pointerEvents="none" style={[styles.thumb, { backgroundColor: ink }, thumb]} />
        </Pressable>
      </GestureDetector>
      {open !== null && scrubbed === null ? (
        <View style={styles.detail}>
          <AppText variant="subheadline" weight="700" color={ink} numberOfLines={2}>
            {slot.title ?? 'Free'}
          </AppText>
          <AppText variant="footnote" color={ink} numberOfLines={2}>
            {slotDetail(slot)}
          </AppText>
        </View>
      ) : (
        <AppText variant="footnote" color={ink} numberOfLines={1}>
          {label}
        </AppText>
      )}
    </View>
  );
}

export function DayRibbon({ now, cards }: { now: Date; cards: TodayCards | null }) {
  const router = useRouter();
  const week = useQuery({
    queryKey: queryKeys.usualWeek,
    queryFn: ({ signal }) => getUsualWeek(signal),
  });
  const blocks = week.data?.blocks;
  const dayKey = now.toDateString();
  const todayIso = isoDate(now);
  const plan = week.data?.days?.find((day) => day.on === todayIso);
  const slots = useMemo(
    () => buildRibbon(new Date(dayKey), blocks ?? [], cards, plan),
    [dayKey, blocks, cards, plan]
  );
  const minutes = now.getHours() * 60 + now.getMinutes();
  const hasWeek = (blocks?.length ?? 0) > 0;

  const [isChanging, setIsChanging] = useState(false);
  // What the day holds now: its own plan, or the usual week for this weekday.
  const dayBlocks: DayBlockDraft[] = useMemo(() => {
    if (plan) return plan.blocks.map(({ label, start, end }) => ({ label, start, end }));
    const weekday = WEEKDAY_NAMES[new Date(dayKey).getDay()];
    return (blocks ?? [])
      .filter((block) => block.days.includes(weekday))
      .map(({ label, start, end }) => ({ label, start, end }));
  }, [plan, blocks, dayKey]);

  const backToUsual = () => {
    haptic.selection();
    track('day_plan_changed', { free: false, reset: true });
    queryClient.setQueryData<UsualWeek>(queryKeys.usualWeek, (current) =>
      current ? { ...current, days: (current.days ?? []).filter((day) => day.on !== todayIso) } : current
    );
    void send(`/me/day-plan/${todayIso}`, 'DELETE', undefined, { collapse: true });
  };

  return (
    <View style={styles.margin}>
      <Tile color="ink" size="small" pattern="stripes" patternSeed="ribbon" style={styles.tile}>
        <TileKicker>{plan ? 'Your day, changed' : 'Your day'}</TileKicker>
        <TileDisplay variant="card" numberOfLines={2}>
          {ribbonHeadline(slots, minutes)}
        </TileDisplay>
        <Strip slots={slots} nowMinutes={minutes} />
        {week.data ? (
          <TileChips>
            <TileChip title="Change today" analyticsId="today.change_day" onPress={() => setIsChanging(true)} />
            <TileChip
              title="What can I do?"
              analyticsId="today.free_time"
              onPress={() => openChatWithPrefill('What can I explore in my free time today? ')}
            />
          </TileChips>
        ) : null}
      </Tile>
      <DayEditSheet
        visible={isChanging}
        on={todayIso}
        blocks={dayBlocks}
        onClose={() => setIsChanging(false)}
        hasWeek={hasWeek}
        onBackToUsual={
          plan
            ? () => {
                setIsChanging(false);
                backToUsual();
              }
            : undefined
        }
        onEditWeek={() => {
          setIsChanging(false);
          router.push('/usual-week');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  margin: {
    marginHorizontal: ScreenMargin - 4,
    marginBottom: 8,
  },
  tile: {
    gap: 8,
  },
  stripArea: {
    gap: 6,
  },
  strip: {
    height: STRIP_HEIGHT,
  },
  blocks: {
    flex: 1,
    flexDirection: 'row',
    gap: 2,
  },
  detail: {
    gap: 1,
  },
  block: {
    borderRadius: 6,
    minWidth: 3,
  },
  thumb: {
    position: 'absolute',
    top: -2,
    bottom: -2,
    width: THUMB_WIDTH,
    borderRadius: 2,
  },
});
