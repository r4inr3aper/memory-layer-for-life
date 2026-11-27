/**
 * The logger's draft (ADR-077): what is on screen while training, in the plain text a person
 * typed, turned into sets only when it is sent.
 *
 * Gyms have bad signal and phones get locked between sets, so nothing here waits on the
 * network. Every change is kept on the device and queued in the outbox, which replaces the
 * day as a whole, so sending it twice or late does no harm.
 *
 * A row filled in from last time is a suggestion. It becomes a set when it is ticked or
 * typed over, so a plan nobody lifted is never recorded.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { isoDate } from '@/lib/life';
import { bodyWeightPath, gymDayPath } from '@/lib/api/gym';
import type {
  GymDay,
  GymDayBody,
  GymMeasure,
  WorkoutFeel,
  WorkoutSetBody,
  WorkoutTarget,
} from '@/lib/api/types';
import { send } from '@/lib/outbox';

const DRAFT_KEY = 'zoop.gym.draft';

// The picker is its own screen, so the keyboard cannot push its search box away. It hands
// back what was chosen through here.
export interface PickedExercise {
  key: string;
  name: string;
  measure: GymMeasure;
  /** The part of the body, when the server has already said. */
  area?: string;
}

let onPicked: ((exercise: PickedExercise) => void) | null = null;

export function awaitExercisePick(handler: (exercise: PickedExercise) => void) {
  onPicked = handler;
}

export function finishExercisePick(exercise: PickedExercise) {
  onPicked?.(exercise);
  onPicked = null;
}
const MINUTE = 60;

export interface DraftSet {
  id: string;
  /** Kilos: the weight, or what is added to bodyweight work. */
  weight: string;
  reps: string;
  /** Seconds for a hold, minutes for cardio. */
  time: string;
  km: string;
  rpe: number | null;
  /** Ticked or typed: a real set, not a suggestion. */
  done: boolean;
}

export interface DraftExercise {
  id: string;
  key: string;
  name: string;
  measure: GymMeasure;
  area?: string;
  sets: DraftSet[];
}

export interface Draft {
  on: string;
  exercises: DraftExercise[];
  feel: WorkoutFeel | null;
  note: string;
  bodyWeight: string;
}

let nextId = 0;

export function newRowId(): string {
  nextId += 1;
  return `${Date.now()}-${nextId}`;
}

function text(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

export function parseNumber(value: string): number | null {
  const cleaned = value.trim().replace(',', '.');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function emptySet(): DraftSet {
  return { id: newRowId(), weight: '', reps: '', time: '', km: '', rpe: null, done: false };
}

/** A set as saved on the server, back in the logger. */
export function setFromSaved(measure: GymMeasure, set: WorkoutSetBody): DraftSet {
  const seconds = set.duration_seconds;
  return {
    id: newRowId(),
    weight: text(set.weight_kg),
    reps: text(set.reps),
    time: seconds ? String(measure === 'cardio' ? Math.round((seconds / MINUTE) * 10) / 10 : seconds) : '',
    km: set.distance_m ? String(Math.round(set.distance_m / 10) / 100) : '',
    rpe: set.rpe ?? null,
    done: true,
  };
}

/** The rows a target suggests: as many sets as last time, not yet done. */
export function setsFromTarget(measure: GymMeasure, target: WorkoutTarget | null): DraftSet[] {
  if (!target) return [emptySet()];
  return Array.from({ length: Math.max(1, target.sets) }, () => ({
    ...setFromSaved(measure, target),
    id: newRowId(),
    done: false,
  }));
}

/** A row as it will be stored, or null while it is not a set yet. */
export function setBody(measure: GymMeasure, set: DraftSet): WorkoutSetBody | null {
  if (!set.done) return null;
  if (measure === 'weight' || measure === 'body') {
    const reps = parseNumber(set.reps);
    if (reps === null || !Number.isInteger(reps) || reps < 1 || reps > 1000) return null;
    const weight = parseNumber(set.weight);
    if (weight !== null && (weight < 0 || weight > 1000)) return null;
    return { reps, weight_kg: weight, rpe: set.rpe };
  }
  const time = parseNumber(set.time);
  if (time === null || time <= 0) return null;
  const seconds = Math.round(measure === 'cardio' ? time * MINUTE : time);
  if (seconds < 1 || seconds > 86400) return null;
  const km = measure === 'cardio' ? parseNumber(set.km) : null;
  const meters = km !== null && km > 0 ? Math.round(km * 1000) : null;
  return { duration_seconds: seconds, distance_m: meters, rpe: set.rpe };
}

/** Whether a row holds enough to be ticked. */
export function canTick(measure: GymMeasure, set: DraftSet): boolean {
  return setBody(measure, { ...set, done: true }) !== null;
}

export function dayBody(draft: Pick<Draft, 'exercises' | 'feel' | 'note'>): GymDayBody {
  return {
    exercises: draft.exercises
      .map((exercise) => ({
        name: exercise.name,
        sets: exercise.sets
          .map((set) => setBody(exercise.measure, set))
          .filter((set): set is WorkoutSetBody => set !== null),
      }))
      .filter((exercise) => exercise.sets.length > 0),
    feel: draft.feel,
    note: draft.note.trim() || null,
  };
}

export function countSets(body: GymDayBody): number {
  return body.exercises.reduce((total, exercise) => total + exercise.sets.length, 0);
}

export function draftFromDay(day: GymDay): Omit<Draft, 'on'> {
  return {
    exercises: day.exercises.map((exercise) => ({
      id: newRowId(),
      key: exercise.key,
      name: exercise.name,
      area: exercise.area,
      measure: exercise.measure,
      sets: exercise.sets.map((set) => setFromSaved(exercise.measure, set)),
    })),
    feel: day.feel,
    note: day.note ?? '',
    bodyWeight: text(day.body_weight_kg),
  };
}

/** Queues the day. A later version replaces this one if it has not left yet. */
export function queueDay(on: string, body: GymDayBody): Promise<void> {
  return send(gymDayPath(on), 'PUT', body, { collapse: true });
}

export function queueBodyWeight(on: string, value: string): Promise<void> {
  const weight = parseNumber(value);
  const valid = weight !== null && weight >= 20 && weight <= 400;
  // Half-typed is not a decision: only an emptied field clears what was saved.
  if (!valid && value.trim()) return Promise.resolve();
  return send(bodyWeightPath(on), 'PUT', { weight_kg: valid ? weight : null }, { collapse: true });
}

export function queueHeight(heightCm: number): Promise<void> {
  return send('/gym/height', 'PUT', { height_cm: heightCm }, { collapse: true });
}

export async function loadDraft(on: string): Promise<Draft | null> {
  try {
    const stored = await AsyncStorage.getItem(DRAFT_KEY);
    const draft = stored ? (JSON.parse(stored) as Draft) : null;
    return draft?.on === on ? draft : null;
  } catch {
    return null;
  }
}

export function saveDraft(draft: Draft) {
  AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft)).catch(() => undefined);
}

export function clearDraft() {
  AsyncStorage.removeItem(DRAFT_KEY).catch(() => undefined);
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseDay(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** "Today", "Yesterday", or "Mon 9 Nov". */
export function dayLabel(iso: string, now: Date = new Date()): string {
  if (iso === isoDate(now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (iso === isoDate(yesterday)) return 'Yesterday';
  return shortDay(iso);
}

export function shortDay(iso: string): string {
  const date = parseDay(iso);
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** "9 Nov", for the edges of a chart. */
export function chartDay(iso: string): string {
  const date = parseDay(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** The last `count` days, oldest first, ending today. */
export function recentDays(count: number, now: Date = new Date()): string[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now);
    date.setDate(now.getDate() - (count - 1 - index));
    return isoDate(date);
  });
}

export function weekdayLetter(iso: string): string {
  return WEEKDAYS[parseDay(iso).getDay()].slice(0, 1);
}

const PLACES = ['1st', '2nd', '3rd'];

/** Where an exercise came in its session: later ones have less left in the tank. */
export function placeLabel(order: number | undefined): string | undefined {
  if (order === undefined) return undefined;
  return `${PLACES[order] ?? `${order + 1}th`} that day`;
}

/** Dumbbells are entered as gyms label them: the weight of one, not the pair. */
export function isDumbbellLift(name: string): boolean {
  return /\bdumbbell|\bdb\b|hammer curl|arnold press/i.test(name);
}
