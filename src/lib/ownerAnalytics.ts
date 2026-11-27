/**
 * Turning the owner's numbers into what a phone can draw (ADR-082). A bar a day stops being
 * readable past about a month, so longer ranges are drawn a bar a week. Pure functions.
 */

export type DailyMetric = 'active' | 'messages' | 'new_people';

export interface Bar {
  start: string;
  value: number;
  days: number;
}

const DAILY_LIMIT = 35;

/** Each week's busiest day for people, since people must not be added up across days; the sum for counts. */
export function toBars(
  series: ({ day: string } & Record<DailyMetric, number>)[],
  metric: DailyMetric
): Bar[] {
  if (series.length <= DAILY_LIMIT) {
    return series.map((point) => ({ start: point.day, value: point[metric], days: 1 }));
  }
  const bars: Bar[] = [];
  // Whole weeks counted back from today, so the last bar is always a full, current one.
  const first = series.length % 7;
  for (let index = first; index < series.length; index += 7) {
    const week = series.slice(index, index + 7);
    const values = week.map((point) => point[metric]);
    bars.push({
      start: week[0].day,
      value: metric === 'active' ? Math.max(...values) : values.reduce((sum, value) => sum + value, 0),
      days: week.length,
    });
  }
  return bars;
}

export function seconds(value: number | null): string {
  if (value === null) return '–';
  return value < 1000 ? `${value} ms` : `${(value / 1000).toFixed(1)} s`;
}

export function duration(totalSeconds: number): string {
  if (totalSeconds < 60) return `${totalSeconds} s`;
  return `${Math.round(totalSeconds / 60)} min`;
}
