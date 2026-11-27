/**
 * The product analytics API (ADR-066): what people do in the app, read back for the operator.
 * Shapes mirror `app/services/analytics.py`.
 */

import { useQuery } from "@tanstack/react-query";

import { request } from "./client";

export interface DayPoint {
  day: string;
  active: number;
  sessions: number;
  events: number;
  messages: number;
  moves: number;
  new_people: number;
}

export interface Overview {
  days: number;
  series: DayPoint[];
  dau: number;
  wau: number;
  mau: number;
  stickiness: number;
  sessions: number;
  session_median_seconds: number;
  session_mean_seconds: number;
}

export interface Retention {
  cohorts: { cohort: string; size: number; weeks: number[] }[];
  day1: number;
  day7: number;
  day30: number;
  people: number;
}

export interface Features {
  active_people: number;
  features: { key: string; label: string; people: number; events: number; adoption: number }[];
  screens: { screen: string; views: number; people: number; minutes: number }[];
  taps: { screen: string | null; kind: string | null; label: string | null; taps: number; people: number }[];
  events: { name: string; events: number; people: number }[];
}

export interface Funnel {
  title: string;
  steps: { label: string; people: number; of_start: number; of_previous: number }[];
}

export interface Performance {
  requests: { method: string; path: string; calls: number; failure_rate: number; p50_ms: number | null; p95_ms: number | null }[];
  replies: {
    count: number;
    failure_rate: number;
    first_words_p50_ms: number | null;
    first_words_p95_ms: number | null;
    total_p50_ms: number | null;
    total_p95_ms: number | null;
  };
  errors: {
    where: string | null;
    error: string | null;
    message: string | null;
    frame: string | null;
    count: number;
    people: number;
    last_seen: string | null;
    versions: string;
  }[];
  networks: { network: string; calls: number; failure_rate: number; p50_ms: number | null }[];
  screens: { screen: string; loads: number; from_cache: number; p50_ms: number | null; p95_ms: number | null }[];
}

export interface Person {
  actor: string;
  user_id: string | null;
  name: string;
  email: string | null;
  first_seen: string;
  last_seen: string;
  days_active: number;
  sessions: number;
  events: number;
  messages: number;
  moves: number;
  errors: number;
  platform: string | null;
  app_version: string | null;
  device: string | null;
}

export interface TimelineEvent {
  at: string;
  name: string;
  screen: string | null;
  props: Record<string, string | number | boolean | null>;
  session: string;
  network: string | null;
  app_version: string;
}

export interface Insight {
  severity: "good" | "info" | "warning" | "bad";
  title: string;
  detail: string;
}

const BASE = "/console/analytics";
// Fresh enough for a dashboard; a refresh button forces it.
const STALE = 60_000;

export const analyticsKeys = {
  all: ["analytics"] as const,
  overview: (days: number) => ["analytics", "overview", days] as const,
  retention: (weeks: number) => ["analytics", "retention", weeks] as const,
  features: (days: number) => ["analytics", "features", days] as const,
  funnels: (days: number) => ["analytics", "funnels", days] as const,
  performance: (days: number) => ["analytics", "performance", days] as const,
  people: (days: number) => ["analytics", "people", days] as const,
  timeline: (actor: string) => ["analytics", "timeline", actor] as const,
  insights: ["analytics", "insights"] as const,
};

export function useOverview(days: number) {
  return useQuery({ queryKey: analyticsKeys.overview(days), queryFn: () => request<Overview>("GET", `${BASE}/overview`, undefined, { days }), staleTime: STALE });
}
export function useRetention(weeks: number) {
  return useQuery({ queryKey: analyticsKeys.retention(weeks), queryFn: () => request<Retention>("GET", `${BASE}/retention`, undefined, { weeks }), staleTime: STALE });
}
export function useFeatures(days: number) {
  return useQuery({ queryKey: analyticsKeys.features(days), queryFn: () => request<Features>("GET", `${BASE}/features`, undefined, { days }), staleTime: STALE });
}
export function useFunnels(days: number) {
  return useQuery({ queryKey: analyticsKeys.funnels(days), queryFn: () => request<Funnel[]>("GET", `${BASE}/funnels`, undefined, { days }), staleTime: STALE });
}
export function usePerformance(days: number) {
  return useQuery({ queryKey: analyticsKeys.performance(days), queryFn: () => request<Performance>("GET", `${BASE}/performance`, undefined, { days }), staleTime: STALE });
}
export function usePeople(days: number) {
  return useQuery({ queryKey: analyticsKeys.people(days), queryFn: () => request<Person[]>("GET", `${BASE}/people`, undefined, { days }), staleTime: STALE });
}
export function useTimeline(actor: string | null) {
  return useQuery({
    queryKey: analyticsKeys.timeline(actor ?? ""),
    queryFn: () => request<TimelineEvent[]>("GET", `${BASE}/people/${encodeURIComponent(actor ?? "")}/timeline`, undefined, { limit: 400 }),
    enabled: actor !== null,
    staleTime: STALE,
  });
}
export function useInsights() {
  return useQuery({ queryKey: analyticsKeys.insights, queryFn: () => request<Insight[]>("GET", `${BASE}/insights`), staleTime: STALE });
}
