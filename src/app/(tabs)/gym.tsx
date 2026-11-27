/**
 * Gym Tab ('/(tabs)/gym', ADR-077): this week, what to do next, the lifts that matter, and
 * the last sessions. Every number and piece of advice is worked out by the backend from what
 * was logged. Logging is one button here, or a sentence in chat.
 */

import { Add01Icon, BodyWeightIcon, SparklesIcon } from '@hugeicons/core-free-icons';
import { useQuery } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { AreaIcon } from '@/components/gym/AreaIcon';
import { AreasCard } from '@/components/gym/AreasCard';
import { ProgressHint } from '@/components/gym/ProgressHint';
import { WeeksChart } from '@/components/gym/WeeksChart';
import { Sparkline } from '@/components/gym/Sparkline';
import { WeekStrip } from '@/components/gym/WeekStrip';
import { Tile, TileBody, TileDisplay, TileKicker } from '@/components/today/Tile';
import { AppText, BottomSheet, Button, Card, EmptyState, ListRow, ListSection } from '@/components/ui';
import { Hues } from '@/constants/colors';
import { Radius, ScreenMargin, Typography, continuous } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { useScreenReady } from '@/hooks/useScreenReady';
import { track } from '@/lib/analytics';
import { getErrorMessage } from '@/lib/api/client';
import { getGym } from '@/lib/api/gym';
import type { GymLift, GymOverview, GymWeek } from '@/lib/api/types';
import { dayLabel, parseNumber, queueBodyWeight, queueHeight } from '@/lib/gym';
import { openChatWithPrefill } from '@/lib/navigation';
import { queryKeys } from '@/lib/query';

const ASK_PROMPT = 'How is my training going? What should I change?';
const TELL_PROMPT = 'I trained today: ';

function bodyValue(data: GymOverview): string | null {
  const parts = [
    data.body ? `${data.body.latest_kg} kg` : null,
    data.height_cm !== null ? `${data.height_cm} cm` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

function weekLine(week: GymWeek): string {
  const parts: string[] = [];
  if (week.volume_kg > 0) parts.push(`${week.volume_kg.toLocaleString()} kg lifted`);
  if (week.volume_change_percent !== null) {
    const change = week.volume_change_percent;
    parts.push(change >= 0 ? `${change}% up on last week so far` : `${-change}% down on last week so far`);
  } else if (week.weeks_running >= 2) {
    parts.push(`${week.weeks_running} weeks running`);
  }
  return parts.join(' · ') || 'A day logged here shows up on this strip.';
}

export default function GymScreen() {
  const styles = useStyles();
  const router = useRouter();
  const gym = useQuery({ queryKey: queryKeys.gym, queryFn: ({ signal }) => getGym(signal) });
  const [isWeighing, setIsWeighing] = useState(false);
  useScreenReady('gym', gym.data !== undefined, !gym.isFetchedAfterMount);

  // A workout can arrive from chat at any moment, so the tab looks again whenever it opens.
  const { refetch } = gym;
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch])
  );

  const data = gym.data;
  if (!data) {
    return (
      <View style={styles.container}>
        {gym.isError ? (
          <EmptyState
            icon={BodyWeightIcon}
            title="Couldn't load your training"
            message={getErrorMessage(gym.error, 'Try again in a moment.')}
            actionTitle="Try again"
            onAction={() => void refetch()}
          />
        ) : null}
      </View>
    );
  }

  const today = data.week.days.find((day) => day.is_today);
  const openLog = () => router.push('/workout/log');
  const sessions = data.week.sessions;

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.margin}>
          <Tile
            color="chilli"
            size="hero"
            pattern="zigzag"
            accessibilityLabel={`This week, ${sessions} ${sessions === 1 ? 'session' : 'sessions'}`}>
            <TileKicker>This week</TileKicker>
            <TileDisplay variant="hero" numberOfLines={1}>
              {sessions === 0 ? 'Nothing yet' : `${sessions} ${sessions === 1 ? 'session' : 'sessions'}`}
            </TileDisplay>
            <WeekStrip days={data.week.days} />
            <TileBody numberOfLines={2}>{weekLine(data.week)}</TileBody>
          </Tile>
          <Button
            title={today?.trained ? 'Add to today' : 'Log today'}
            variant="filled"
            size="large"
            block
            icon={Add01Icon}
            analyticsId="gym.log"
            onPress={openLog}
            style={styles.logButton}
          />
        </View>

        {data.total_sessions === 0 ? <FirstSession /> : <Progress data={data} onWeigh={() => setIsWeighing(true)} />}
      </ScrollView>

      <BodySheet
        visible={isWeighing}
        today={data.today}
        weight={data.body?.latest_kg ?? null}
        height={data.height_cm}
        onClose={() => setIsWeighing(false)}
      />
    </View>
  );
}

function FirstSession() {
  const styles = useStyles();
  return (
    <View style={styles.margin}>
      <Card style={styles.firstCard}>
        <AppText variant="headline">Or just say it</AppText>
        <AppText variant="subheadline" color="secondary">
          Tell Zoop “bench 80 for 3 sets of 8, then a 20 minute run” and it lands here, set by
          set. After a few sessions you get targets and advice from your own numbers.
        </AppText>
        <Button
          title="Tell Zoop"
          variant="tinted"
          size="medium"
          analyticsId="gym.tell"
          onPress={() => openChatWithPrefill(TELL_PROMPT)}
        />
      </Card>
    </View>
  );
}

function Progress({ data, onWeigh }: { data: GymOverview; onWeigh: () => void }) {
  const router = useRouter();
  return (
    <>
      <ListSection header="What to do next">
        {[
          ...data.notes.map((note) => (
            <ListRow
              key={note.kind}
              title={note.title}
              subtitle={note.detail}
              subtitleLines={5}
              onPress={() => {
                track('gym_advice_opened', { kind: note.kind });
                openChatWithPrefill(note.prompt);
              }}
              accessibilityHint="Asks Zoop about this"
            />
          )),
          <ListRow
            key="ask"
            icon={SparklesIcon}
            iconColor={Hues.purple}
            title="Ask Zoop about your training"
            onPress={() => openChatWithPrefill(ASK_PROMPT)}
          />,
        ]}
      </ListSection>

      <AreasCard areas={data.areas} />
      <WeeksChart weeks={data.weeks} />

      {data.lifts.length > 0 ? (
        <ListSection header="Your lifts" footer="The change is over the last 8 weeks. For weights, it is your estimated one-rep max.">
          {data.lifts.map((lift) => (
            <LiftRow key={lift.key} lift={lift} onPress={() => router.push({ pathname: '/workout/[exercise]', params: { exercise: lift.key } })} />
          ))}
        </ListSection>
      ) : null}

      <ListSection>
        <ListRow
          icon={BodyWeightIcon}
          iconColor={Hues.teal}
          title="Body"
          subtitle={
            data.body
              ? `${dayLabel(data.body.latest_on)}${data.body.change_label ? ` · ${data.body.change_label} in 30 days` : ''}`
              : undefined
          }
          value={bodyValue(data) ?? 'Add'}
          onPress={onWeigh}
        />
      </ListSection>

      <ListSection header="Recent">
        {data.recent.map((session) => (
          <ListRow
            key={session.on}
            title={`${session.title} · ${dayLabel(session.on)}`}
            subtitle={session.summary}
            value={`${session.sets} ${session.sets === 1 ? 'set' : 'sets'}`}
            leading={<AreaIcon area={session.areas[0] ?? 'other'} />}
            onPress={() => router.push({ pathname: '/workout/session', params: { date: session.on } })}
          />
        ))}
      </ListSection>
    </>
  );
}

function LiftRow({ lift, onPress }: { lift: GymLift; onPress: () => void }) {
  return (
    <ListRow
      title={lift.name}
      leading={<AreaIcon area={lift.area} />}
      subtitle={lift.next ? `Next: ${lift.next.text}` : `Best: ${lift.best_label}`}
      onPress={onPress}
      accessibilityLabel={`${lift.name}. ${lift.next ? `Next ${lift.next.text}` : `Best ${lift.best_label}`}${lift.change_label ? `. ${lift.change_label}` : ''}`}
      accessory={<ProgressHint label={lift.change_label} improving={lift.improving} chart={<Sparkline values={lift.points.map((point) => point.value)} />} />}
    />
  );
}

function BodySheet({
  visible,
  today,
  weight,
  height,
  onClose,
}: {
  visible: boolean;
  today: string;
  weight: number | null;
  height: number | null;
  onClose: () => void;
}) {
  const [weightText, setWeightText] = useState('');
  const [heightText, setHeightText] = useState('');
  const newWeight = parseNumber(weightText);
  const newHeight = parseNumber(heightText);
  const weightOk = weightText.trim() === '' || (newWeight !== null && newWeight >= 20 && newWeight <= 400);
  const heightOk = heightText.trim() === '' || (newHeight !== null && newHeight >= 50 && newHeight <= 260);
  const anything = weightText.trim() !== '' || heightText.trim() !== '';

  const close = () => {
    setWeightText('');
    setHeightText('');
    onClose();
  };

  const save = () => {
    if (!anything || !weightOk || !heightOk) return;
    track('gym_body_saved', { weight: weightText.trim() !== '', height: heightText.trim() !== '' });
    if (weightText.trim()) void queueBodyWeight(today, weightText);
    if (heightText.trim() && newHeight !== null) void queueHeight(newHeight);
    close();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      title="Body"
      leftAction={{ label: 'Cancel', onPress: close }}
      rightAction={{ label: 'Save', onPress: save, disabled: !anything || !weightOk || !heightOk }}>
      <BodyField
        label="Weight"
        unit="kg"
        value={weightText}
        onChange={setWeightText}
        placeholder={weight !== null ? String(weight) : '75'}
        autoFocus
      />
      <BodyField
        label="Height"
        unit="cm"
        value={heightText}
        onChange={setHeightText}
        placeholder={height !== null ? String(height) : '175'}
      />
    </BottomSheet>
  );
}

function BodyField({
  label,
  unit,
  value,
  onChange,
  placeholder,
  autoFocus = false,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  return (
    <View style={[styles.weightField, continuous]}>
      <AppText variant="body" style={styles.fieldLabel}>
        {label}
      </AppText>
      <TextInput
        style={styles.weightInput}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={Colors.placeholder}
        keyboardType="decimal-pad"
        autoFocus={autoFocus}
        accessibilityLabel={`${label} in ${unit === 'kg' ? 'kilos' : 'centimetres'}`}
      />
      <AppText variant="body" color="secondary">
        {unit}
      </AppText>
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
      paddingTop: 4,
      paddingBottom: 32,
    },
    margin: {
      marginHorizontal: ScreenMargin,
    },
    logButton: {
      marginTop: 10,
      marginBottom: 8,
    },
    firstCard: {
      gap: 8,
      marginTop: 8,
      alignItems: 'flex-start',
    },
    weightField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      height: 56,
      marginHorizontal: ScreenMargin,
      marginBottom: 8,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
    },
    fieldLabel: {
      width: 72,
    },
    weightInput: {
      ...Typography.title3,
      flex: 1,
      minWidth: 0,
      color: Colors.label,
      paddingVertical: 0,
      textAlign: 'right',
    },
  })
);
