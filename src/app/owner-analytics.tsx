/**
 * App analytics ('/owner-analytics', ADR-082): the operator's dashboard, on the owner's phone.
 * Who is coming back, what they use, where they drop off, and what is slow or broken. Counts
 * only, as with the rest of the console: nothing here is tied to one person's words.
 */

import { AlertCircleIcon, ChartLineData02Icon } from '@hugeicons/core-free-icons';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ActivityIndicator, type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Line, Rect } from 'react-native-svg';
import { AppText, Card, EmptyState, ListRow, ListSection, ScreenHeader, SegmentedControl } from '@/components/ui';
import { ScreenMargin } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { useRequireSession } from '@/hooks/useRequireSession';
import { getErrorMessage } from '@/lib/api/client';
import {
  getOwnerAnalytics,
  getOwnerAnalyticsDetails,
  type OwnerAnalytics,
  type OwnerAnalyticsDetails,
} from '@/lib/api/owner';
import { haptic } from '@/lib/haptics';
import { type Bar, type DailyMetric, duration, seconds, toBars } from '@/lib/ownerAnalytics';
import { queryKeys } from '@/lib/query';

const RANGES = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
];
const METRICS: { value: DailyMetric; label: string; noun: string }[] = [
  { value: 'active', label: 'People', noun: 'people' },
  { value: 'messages', label: 'Messages', noun: 'messages' },
  { value: 'new_people', label: 'New', noun: 'new people' },
];
const CHART_HEIGHT = 120;
const GAP = 2;
const MIN_BAR = 3;

function dayName(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function OwnerAnalyticsScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const hasSession = useRequireSession();
  const [range, setRange] = useState('30');
  const days = Number(range);
  const query = useQuery({
    queryKey: queryKeys.ownerAnalytics(days),
    queryFn: ({ signal }) => getOwnerAnalytics(days, signal),
    enabled: hasSession,
    // The numbers on screen stay put while another range loads.
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const details = useQuery({
    queryKey: queryKeys.ownerAnalyticsDetails(days),
    queryFn: ({ signal }) => getOwnerAnalyticsDetails(days, signal),
    enabled: hasSession,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const data = query.data;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeader title="App analytics" fallbackHref="/owner" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.margin}>
          <SegmentedControl segments={RANGES} value={range} onChange={setRange} />
        </View>
        {!data ? (
          query.isError ? (
            <Card style={[styles.margin, styles.top]}>
              <EmptyState
                compact
                icon={AlertCircleIcon}
                title="Couldn't load the numbers"
                message={getErrorMessage(query.error, '')}
                actionTitle="Try again"
                onAction={() => void query.refetch()}
              />
            </Card>
          ) : (
            <ActivityIndicator style={styles.spinner} color={Colors.systemGray} />
          )
        ) : data.overview.mau === 0 && data.overview.sessions === 0 ? (
          <Card style={[styles.margin, styles.top]}>
            <EmptyState
              compact
              icon={ChartLineData02Icon}
              title="Nothing recorded yet"
              message="This fills in as people use the app."
            />
          </Card>
        ) : (
          <Dashboard data={data} details={details.data} failed={details.isError && !details.data} onRetry={() => void details.refetch()} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Dashboard({
  data,
  details,
  failed,
  onRetry,
}: {
  data: OwnerAnalytics;
  details: OwnerAnalyticsDetails | undefined;
  failed: boolean;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const { overview, retention } = data;
  return (
    <>
      <View style={[styles.stats, styles.top]}>
        <Stat label="Today" value={String(overview.dau)} />
        <Stat label="This week" value={String(overview.wau)} />
        <Stat label="This month" value={String(overview.mau)} />
      </View>
      <View style={[styles.stats, styles.statsNext]}>
        <Stat label="Next day" value={`${retention.day1}%`} />
        <Stat label="After a week" value={`${retention.day7}%`} />
        <Stat label="Typical visit" value={duration(overview.session_median_seconds)} />
      </View>

      <TrendCard series={overview.series} />

      {details ? (
        <DetailSections details={details} />
      ) : failed ? (
        <ListSection footer="The numbers above are up to date." style={styles.section}>
          <ListRow title="Couldn't load the rest. Try again" action onPress={onRetry} />
        </ListSection>
      ) : (
        <ActivityIndicator style={styles.spinner} color={Colors.systemGray} />
      )}
    </>
  );
}

function DetailSections({ details }: { details: OwnerAnalyticsDetails }) {
  const styles = useStyles();
  const { replies } = details;
  return (
    <>
      {details.insights.length ? (
        <ListSection header="What stands out" style={styles.section}>
          {details.insights.map((item) => (
            <ListRow key={item.title} title={item.title} numberOfLines={3} subtitle={item.detail} subtitleLines={3} />
          ))}
        </ListSection>
      ) : null}

      {details.funnels.map((funnel) => (
        <ListSection key={funnel.title} header={funnel.title} style={styles.section}>
          {funnel.steps.map((step) => (
            <ListRow key={step.label} title={step.label} value={`${step.people} · ${step.of_start}%`} />
          ))}
        </ListSection>
      ))}

      {details.features.length ? (
        <ListSection header="What people use" style={styles.section}>
          {details.features.slice(0, 10).map((feature) => (
            <ListRow key={feature.key} title={feature.label} value={`${feature.people} · ${feature.adoption}%`} />
          ))}
        </ListSection>
      ) : null}

      <ListSection header="Replies" style={styles.section}>
        <ListRow title="First words" value={seconds(replies.first_words_p50_ms)} />
        <ListRow title="Whole reply" value={seconds(replies.total_p50_ms)} />
        <ListRow title="Failed" value={`${replies.failure_rate}% of ${replies.count}`} />
      </ListSection>

      {details.errors.length ? (
        <ListSection header="App errors" style={styles.section}>
          {details.errors.map((error) => (
            <ListRow
              key={`${error.where}-${error.error}`}
              title={error.error ?? 'Unknown error'}
              numberOfLines={2}
              subtitle={error.where ?? undefined}
              value={`${error.count}×`}
            />
          ))}
        </ListSection>
      ) : null}

      {details.slow_requests.length ? (
        <ListSection header="Slowest calls" footer="95% of calls finish within this time." style={styles.section}>
          {details.slow_requests.map((request) => (
            <ListRow
              key={`${request.method}-${request.path}`}
              title={`${request.method} ${request.path}`}
              numberOfLines={1}
              subtitle={`${request.calls} calls`}
              value={seconds(request.p95_ms)}
            />
          ))}
        </ListSection>
      ) : null}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <Card style={styles.stat}>
      <AppText variant="title3" weight="700" numberOfLines={1}>
        {value}
      </AppText>
      <AppText variant="caption1" color="secondary" numberOfLines={1}>
        {label}
      </AppText>
    </Card>
  );
}

/** One measure at a time: people and messages are different scales and never share an axis. */
function TrendCard({ series }: { series: OwnerAnalytics['overview']['series'] }) {
  const styles = useStyles();
  const Colors = usePalette();
  const [metric, setMetric] = useState<DailyMetric>('active');
  const [picked, setPicked] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const bars = toBars(series, metric);
  const index = picked !== null && picked < bars.length ? picked : bars.length - 1;
  const selected: Bar | undefined = bars[index];
  const most = Math.max(...bars.map((bar) => bar.value), 1);
  const barWidth = width > 0 ? Math.max(1, (width - GAP * (bars.length - 1)) / bars.length) : 0;
  const noun = METRICS.find((item) => item.value === metric)?.noun ?? '';

  return (
    <Card style={[styles.margin, styles.section]}>
      <SegmentedControl
        segments={METRICS}
        value={metric}
        onChange={(next) => {
          setMetric(next);
          setPicked(null);
        }}
      />
      {selected ? (
        <View style={styles.caption}>
          <AppText variant="headline">{`${selected.value} ${noun}`}</AppText>
          <AppText variant="footnote" color="secondary">
            {selected.days > 1 ? `Week of ${dayName(selected.start)}` : dayName(selected.start)}
          </AppText>
        </View>
      ) : null}
      <Pressable
        onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
        accessibilityRole="image"
        accessibilityLabel={`${noun} over time. Latest ${bars[bars.length - 1]?.value ?? 0}.`}
        onPress={(event) => {
          if (barWidth <= 0) return;
          const next = Math.max(0, Math.min(bars.length - 1, Math.floor(event.nativeEvent.locationX / (barWidth + GAP))));
          if (next !== index) haptic.selection();
          setPicked(next);
        }}>
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            {bars.map((bar, position) => {
              const height = bar.value > 0 ? Math.max(MIN_BAR, (bar.value / most) * (CHART_HEIGHT - 2)) : 0;
              return (
                <Rect
                  key={bar.start}
                  x={position * (barWidth + GAP)}
                  y={CHART_HEIGHT - 1 - height}
                  width={barWidth}
                  height={height}
                  rx={Math.min(4, barWidth / 2)}
                  fill={position === index ? Colors.tint : Colors.tertiaryFill}
                />
              );
            })}
            <Line x1={0} x2={width} y1={CHART_HEIGHT - 0.5} y2={CHART_HEIGHT - 0.5} stroke={Colors.separator} strokeWidth={1} />
          </Svg>
        ) : (
          <View style={styles.placeholder} />
        )}
      </Pressable>
    </Card>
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
    top: {
      marginTop: 12,
    },
    spinner: {
      marginTop: 48,
    },
    stats: {
      flexDirection: 'row',
      gap: 8,
      marginHorizontal: ScreenMargin,
    },
    statsNext: {
      marginTop: 8,
    },
    stat: {
      flex: 1,
      gap: 2,
    },
    section: {
      marginTop: 16,
    },
    caption: {
      marginTop: 12,
      marginBottom: 8,
    },
    placeholder: {
      height: CHART_HEIGHT,
    },
  })
);
