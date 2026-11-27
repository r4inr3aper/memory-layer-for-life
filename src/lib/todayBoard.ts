/**
 * The Today screen's rules, with no UI: what the day is, and what deserves a tile.
 *
 * The grid is the priority list. The most pressing thing gets the biggest tile, so a heavy
 * day looks packed and a calm day looks open, and a person can read how the day is going
 * before reading a word. The screen also changes with the hour: Plan in the morning, Now in
 * the afternoon, Close at night.
 *
 * Everything here comes from what the API returned. Nothing is invented to fill a box: a
 * tile with nothing true to say does not appear.
 */

import type { TileColor } from '@/constants/colors';
import type { DayPlan, FollowUp, Hand, MemoryItem, Move, Story, TodayCards, UsualBlock, WeekdayName } from '@/lib/api/types';

export type DayMode = 'plan' | 'now' | 'close';

/** `hero` and `wide` take the full width; `square` and `small` share a row. */
export type TileSize = 'calm' | 'hero' | 'wide' | 'square' | 'small';

interface TileBase {
  key: string;
  size: TileSize;
  color: TileColor;
}

export type BoardTile = TileBase &
  (
    | { kind: 'headline'; kicker: string; title: string; body: string | null }
    | { kind: 'meeting'; kicker: string; title: string; note: string | null }
    | { kind: 'next'; items: MemoryItem[]; done: MemoryItem[]; kicker?: string }
    | { kind: 'onIt'; count: number; note: string }
    | { kind: 'spark'; move: Move }
    | { kind: 'thought'; kicker: string; memory: MemoryItem; ago: string }
    | { kind: 'moment'; title: string; line: string }
    | { kind: 'slipped'; memory: MemoryItem; today: string }
    | { kind: 'tomorrow'; title: string; due: number }
    | { kind: 'quest'; quest: Quest }
  );

export interface Quest {
  id: 'tell' | 'calendar' | 'move';
  title: string;
  detail: string;
  color: TileColor;
  done: boolean;
}

export interface QuestState {
  told: boolean;
  calendar: boolean;
  played: boolean;
}

export interface BoardInput {
  now: Date;
  cards: TodayCards;
  followUps: FollowUp[];
  hand: Hand | null;
  /** Finished today. */
  doneToday: number;
  doneItems?: MemoryItem[];
  /** Set for someone with nothing on the board yet: Day 1 is a short list of quests. */
  quests: QuestState | null;
  firstName: string | null;
  story?: Story | null;
}

export interface Board {
  mode: DayMode;
  eyebrow: string;
  title: string;
  tiles: BoardTile[];
}

export type BoardRow =
  | { type: 'one'; tile: BoardTile }
  | { type: 'pair'; left: BoardTile; right: BoardTile }
  | { type: 'stack'; square: BoardTile; top: BoardTile; bottom: BoardTile };

const PLAN_STARTS = 5;
const NOW_STARTS = 12;
const CLOSE_STARTS = 20;
const NEXT_SHOWN = 3;
// Ticked today: they stay, ticked, so a finished thing does not just vanish.
const DONE_SHOWN = 4;
const SOON_MINUTES = 180;
const NEWS_HOURS = 24;
// What needs you, then what has been on your mind. More than this stops being glanceable.
const MAX_TILES = 5;
const MAX_TILES_AT_NIGHT = 5;
const DONE_AT_NIGHT = 8;
const DAY_MS = 24 * 60 * 60 * 1000;
const MOMENT_DAYS = 7;

const COUNT_WORDS = ['Nothing', 'One thing', 'Two things', 'Three things'];

export function dayMode(now: Date): DayMode {
  const hour = now.getHours();
  if (hour >= PLAN_STARTS && hour < NOW_STARTS) return 'plan';
  if (hour >= NOW_STARTS && hour < CLOSE_STARTS) return 'now';
  return 'close';
}

/**
 * A calendar event's start, from the text the backend writes: "Standup (Thu 6 Nov at 11:00,
 * at Office)". All-day events have none.
 */
export function eventMinutes(content: string): number | null {
  const match = /\bat (\d{2}):(\d{2})\b/.exec(content);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function timeLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** An event's name, without the date and place the backend adds for search. */
export function eventName(memory: MemoryItem): string {
  return (memory.title || memory.content).replace(/\s*\([^)]*\)\s*$/, '').trim();
}

function minutesOfDay(now: Date): number {
  return now.getHours() * 60 + now.getMinutes();
}

function todaysEvents(cards: TodayCards) {
  return cards.meetings
    .filter((meeting) => meeting.event.due_on === cards.today)
    .map((meeting) => ({ meeting, start: eventMinutes(meeting.event.content) }))
    .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
}

/** What today really hangs on, most pressing first, each as a short sentence. */
function whatMatters(cards: TodayCards): string[] {
  const overdue = cards.next_actions.filter(
    (item) => item.due_on !== null && item.due_on <= cards.today
  );
  return [
    ...overdue.map((item) => `${item.title || item.content}.`),
    ...todaysEvents(cards).map(({ meeting, start }) =>
      start === null
        ? `${eventName(meeting.event)}.`
        : `${eventName(meeting.event)} at ${timeLabel(start)}.`
    ),
  ];
}

function headline(cards: TodayCards, watching: number, kicker: string): BoardTile {
  const matters = whatMatters(cards);
  if (matters.length === 0) {
    const thinking = (cards.on_your_mind?.length ?? 0) > 0;
    return {
      key: 'headline',
      kind: 'headline',
      // With thoughts under it, the calm tile leaves them room.
      size: thinking ? 'hero' : 'calm',
      color: 'sky',
      kicker,
      title: kicker === 'This weekend' ? 'Nothing needs you this weekend.' : 'Nothing needs you today.',
      body: watching > 0 ? `Go outside. I'm keeping an eye on ${watching}.` : 'Go outside.',
    };
  }
  const count = matters.length;
  return {
    key: 'headline',
    kind: 'headline',
    size: 'hero',
    color: 'marigold',
    kicker,
    title:
      count < COUNT_WORDS.length
        ? `${COUNT_WORDS[count]} ${count === 1 ? 'matters' : 'matter'} today.`
        : `A full one. ${count} things today.`,
    body: matters.slice(0, 2).join(' '),
  };
}

function nextTile(input: BoardInput, size: TileSize): BoardTile[] {
  const items = input.cards.next_actions.slice(0, NEXT_SHOWN);
  const done = (input.doneItems ?? []).slice(0, DONE_SHOWN);
  return items.length || done.length
    ? [{ key: 'next', kind: 'next', size, color: 'paper', items, done }]
    : [];
}

function onItTile(followUps: FollowUp[]): BoardTile[] {
  const open = followUps.filter((item) => item.status === 'open');
  if (open.length === 0) return [];
  return [
    {
      key: 'on-it',
      kind: 'onIt',
      size: 'wide',
      color: 'parrot',
      count: open.length,
      note: open[0].latest ?? open[0].title,
    },
  ];
}

function sparkTile(hand: Hand | null, size: TileSize): BoardTile[] {
  return hand ? [{ key: 'spark', kind: 'spark', size, color: 'lilac', move: hand.spark }] : [];
}

function ago(iso: string, now: Date): string {
  const days = Math.round((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

/** What the user has been thinking about, in their own conversations. */
/** The latest thing the user lived, from the last week. Nothing true, no tile. */
function momentTile(input: BoardInput): BoardTile[] {
  const latest = input.story?.days[0];
  const moment = latest?.moments[0];
  if (!latest || !moment) return [];
  const age = (input.now.getTime() - new Date(`${latest.day}T12:00:00`).getTime()) / DAY_MS;
  if (age > MOMENT_DAYS) return [];
  return [
    {
      key: 'moment',
      kind: 'moment',
      size: 'wide',
      color: 'rani',
      title: moment.title,
      line: input.story?.summary ?? 'Worth remembering.',
    },
  ];
}

function thoughtTiles(input: BoardInput): BoardTile[] {
  const { cards, now } = input;
  const [first, second] = cards.on_your_mind ?? [];
  const older = cards.resurface ?? cards.decision_check ?? null;
  const tiles: BoardTile[] = [];
  if (first) {
    tiles.push({
      key: 'thought-1',
      kind: 'thought',
      size: 'wide',
      color: 'indigo',
      kicker: 'On your mind',
      memory: first,
      ago: ago(first.created_at, now),
    });
  }
  if (second) {
    tiles.push({
      key: 'thought-2',
      kind: 'thought',
      size: older ? 'square' : 'wide',
      color: 'peacock',
      kicker: 'You also said',
      memory: second,
      ago: ago(second.created_at, now),
    });
  }
  if (older) {
    tiles.push({
      key: 'thought-older',
      kind: 'thought',
      size: second ? 'square' : 'wide',
      color: 'rani',
      kicker: cards.resurface ? 'Still on?' : 'How did this go?',
      memory: older,
      ago: ago(older.created_at, now),
    });
  }
  return tiles;
}

function planBoard(input: BoardInput, kicker: string): BoardTile[] {
  const { cards, followUps, hand } = input;
  const open = followUps.filter((item) => item.status === 'open').length;
  const top = headline(cards, open, kicker);
  // A calm day stays open: a fact, and a little air.
  if (top.size === 'calm') return [top, ...momentTile(input), ...sparkTile(hand, 'wide')];
  if (top.key === 'headline' && top.kind === 'headline' && top.color === 'sky') {
    return [top, ...nextTile(input, 'wide'), ...momentTile(input), ...thoughtTiles(input), ...sparkTile(hand, 'wide')];
  }
  const [next] = todaysEvents(cards);
  const meeting: BoardTile[] = next
    ? [
        {
          key: 'meeting',
          kind: 'meeting',
          size: 'wide',
          color: 'indigo',
          kicker: next.start === null ? 'Today' : timeLabel(next.start),
          title: eventName(next.meeting.event),
          note: next.meeting.related[0]
            ? next.meeting.related[0].title || next.meeting.related[0].content
            : null,
        },
      ]
    : [];
  return [top, ...meeting, ...nextTile(input, 'wide'), ...thoughtTiles(input), ...onItTile(followUps)];
}

function nowHero(input: BoardInput): BoardTile {
  const { cards, followUps, now } = input;
  const minutes = minutesOfDay(now);
  const soon = todaysEvents(cards).find(
    ({ start }) => start !== null && start >= minutes && start - minutes <= SOON_MINUTES
  );
  if (soon && soon.start !== null) {
    const [note] = soon.meeting.related;
    return {
      key: 'meeting',
      kind: 'meeting',
      size: 'hero',
      color: 'rani',
      kicker: `In ${soon.start - minutes} minutes`,
      title: eventName(soon.meeting.event),
      note: note ? note.title || note.content : null,
    };
  }
  const news = followUps.find(
    (item) =>
      item.status === 'open' &&
      item.latest !== null &&
      now.getTime() - new Date(item.created_at).getTime() < NEWS_HOURS * 3_600_000
  );
  if (news?.latest) {
    return {
      key: 'headline',
      kind: 'headline',
      size: 'hero',
      color: 'parrot',
      kicker: news.title,
      title: news.latest,
      body: null,
    };
  }
  return listHero(input);
}

function hero(kicker: string, title: string, body: string | null, color: TileColor): BoardTile {
  return { key: 'headline', kind: 'headline', size: 'hero', color, kicker, title, body };
}

/**
 * What the afternoon says about the list. One thing gets named only when something singles
 * it out: it has a time on it, or it is all that is left. Picking one of several would be a
 * guess dressed up as advice, so several are counted and shown together underneath.
 */
function listHero(input: BoardInput): BoardTile {
  const { cards, now } = input;
  const timed = cards.next_actions
    .filter((item) => item.remind_at && soonEnough(item.remind_at, now))
    .sort((a, b) => (a.remind_at ?? '').localeCompare(b.remind_at ?? ''))[0];
  if (timed?.remind_at) {
    return hero(`At ${clock12(minutesOfDay(new Date(timed.remind_at)))}`, timed.title || timed.content, null, 'marigold');
  }
  const left = cards.next_actions.filter((item) => item.due_on !== null && item.due_on <= cards.today);
  if (left.length === 1) {
    return hero('The last one today', left[0].title || left[0].content, null, 'marigold');
  }
  if (left.length > 1) {
    return hero('Today', `${left.length} things left.`, 'Start with whichever is easiest.', 'marigold');
  }
  if (input.doneToday > 0) {
    return hero('Today', 'All done.', `${input.doneToday} ticked off. The rest of the day is yours.`, 'parrot');
  }
  if (cards.next_actions.length > 0) {
    const count = cards.next_actions.length;
    return hero('Today', 'Nothing due.', `${count} on your list, whenever you feel like it.`, 'sky');
  }
  return {
    key: 'headline',
    kind: 'headline',
    size: 'calm',
    color: 'sky',
    kicker: 'Today',
    title: 'All clear.',
    body: 'Nothing is asking for you this afternoon.',
  };
}

function soonEnough(iso: string, now: Date): boolean {
  const minutes = (new Date(iso).getTime() - now.getTime()) / 60_000;
  return minutes >= 0 && minutes <= SOON_MINUTES;
}

/** "5:30 pm", or "10 am" on the hour. */
export function clock12(minutes: number): string {
  const hour = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  const suffix = hour >= 12 ? 'pm' : 'am';
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  return minute === 0 ? `${shown} ${suffix}` : `${shown}:${String(minute).padStart(2, '0')} ${suffix}`;
}

function nowBoard(input: BoardInput): BoardTile[] {
  const { followUps, hand } = input;
  return [
    nowHero(input),
    ...nextTile(input, 'wide'),
    ...momentTile(input),
    ...thoughtTiles(input),
    ...onItTile(followUps),
    ...sparkTile(hand, 'wide'),
  ];
}

/** The day after `day`, both YYYY-MM-DD. */
function nextDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + 1));
  return next.toISOString().slice(0, 10);
}

function closeBoard(input: BoardInput): BoardTile[] {
  const { cards, doneToday } = input;
  const slipped = cards.next_actions.filter(
    (item) => item.due_on !== null && item.due_on <= cards.today
  );
  const tiles: BoardTile[] = [
    {
      key: 'headline',
      kind: 'headline',
      size: 'hero',
      color: 'indigo',
      kicker: 'Today',
      title: doneToday > 0 ? `${doneToday} done.` : 'A quiet one.',
      body:
        slipped.length === 0
          ? 'Nothing slipped.'
          : `${slipped.length === 1 ? 'One thing' : `${slipped.length} things`} slipped.`,
    },
  ];
  const done = input.doneItems ?? [];
  if (done.length > 0) {
    tiles.push({
      key: 'done',
      kind: 'next',
      size: 'wide',
      color: 'paper',
      kicker: 'Done today',
      items: [],
      done: done.slice(0, DONE_AT_NIGHT),
    });
  }
  if (slipped[0]) {
    tiles.push({
      key: 'slipped',
      kind: 'slipped',
      size: 'wide',
      color: 'ink',
      memory: slipped[0],
      today: cards.today,
    });
  }
  if (cards.past_you) {
    tiles.push({
      key: 'past-you',
      kind: 'thought',
      size: 'wide',
      color: 'peach',
      kicker: 'Past you',
      memory: cards.past_you,
      ago: ago(cards.past_you.created_at, input.now),
    });
  } else {
    tiles.push(...thoughtTiles(input).slice(0, 1));
  }
  tiles.push(...momentTile(input));
  const tomorrowDate = nextDay(cards.today);
  const dueTomorrow = cards.next_actions.filter((item) => item.due_on === tomorrowDate).length;
  const tomorrow = cards.meetings.find((meeting) => meeting.event.due_on !== cards.today);
  if (tomorrow || dueTomorrow > 0) {
    const start = tomorrow ? eventMinutes(tomorrow.event.content) : null;
    tiles.push({
      key: 'tomorrow',
      kind: 'tomorrow',
      size: 'wide',
      color: 'peach',
      title: tomorrow
        ? `${start === null ? '' : `${timeLabel(start)} `}${eventName(tomorrow.event)}`
        : `${dueTomorrow === 1 ? 'One thing' : `${dueTomorrow} things`} due`,
      due: dueTomorrow,
    });
  }
  return tiles;
}

const QUESTS: Omit<Quest, 'done'>[] = [
  {
    id: 'tell',
    title: 'Tell me one true thing',
    detail: 'What you do, who matters, what you love.',
    color: 'rani',
  },
  {
    id: 'calendar',
    title: 'Connect your calendar',
    detail: 'So I can see the shape of your day.',
    color: 'indigo',
  },
  {
    id: 'move',
    title: 'Open your mind',
    detail: 'What you tell me, read back together.',
    color: 'marigold',
  },
];

function questState(id: Quest['id'], state: QuestState): boolean {
  if (id === 'tell') return state.told;
  if (id === 'calendar') return state.calendar;
  return state.played;
}

function dayOneBoard(state: QuestState): BoardTile[] {
  const quests = QUESTS.map((quest) => ({ ...quest, done: questState(quest.id, state) }));
  return quests.map(
    (quest): BoardTile => ({
      key: `quest-${quest.id}`,
      kind: 'quest',
      size: 'wide',
      color: quest.done ? quest.color : 'mono',
      quest,
    })
  );
}

function dateLabel(now: Date): string {
  return now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function isWeekend(now: Date): boolean {
  const day = now.getDay();
  return day === 0 || day === 6;
}

export function buildBoard(input: BoardInput): Board {
  const mode = dayMode(input.now);
  const label = dateLabel(input.now);
  const name = input.firstName;
  const weekend = isWeekend(input.now);
  if (input.quests) {
    const done = Object.values(input.quests).filter(Boolean).length;
    return {
      mode: 'plan',
      eyebrow: `${done} of ${QUESTS.length} colours`,
      title: 'Colour me in',
      tiles: dayOneBoard(input.quests),
    };
  }
  const weekday = WEEKDAY_NAMES[input.now.getDay()];
  if (mode === 'plan') {
    return {
      mode,
      eyebrow: `${label} · ${weekend ? 'Weekend' : 'Plan'}`,
      title: weekend ? (name ? `Slow morning, ${name}` : 'Slow morning') : name ? `Morning, ${name}` : 'Morning',
      tiles: planBoard(input, weekend ? 'This weekend' : 'Today').slice(0, MAX_TILES),
    };
  }
  if (mode === 'now') {
    return {
      mode,
      eyebrow: `${label} · ${weekend ? 'Weekend' : 'Now'}`,
      title: weekend ? weekday : 'Now',
      tiles: nowBoard(input).slice(0, MAX_TILES),
    };
  }
  return {
    mode,
    eyebrow: `${label} · Close`,
    title: input.now.getDay() === 0 ? 'Sunday night' : 'Close the day',
    tiles: closeBoard(input).slice(0, MAX_TILES_AT_NIGHT),
  };
}

// --- The day's ribbon --------------------------------------------------------------------

export interface RibbonSlot {
  start: number;
  end: number;
  /** What is happening, or null when the time is free. */
  title: string | null;
  /** Runs past midnight: the minute it really ends tomorrow. The strip stops at midnight. */
  until?: number;
  /** Where it comes from, to say so when someone taps it. */
  source?: 'week' | 'today' | 'calendar';
}

const RIBBON_START = 6 * 60;
const RIBBON_END = 24 * 60;
const MEETING_MINUTES = 60;
const JS_DAYS: WeekdayName[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function toMinutes(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
}

/**
 * The day in order: the usual week's blocks for today, or the date's own plan when it has
 * one (a holiday has no blocks at all), then today's calendar on top of them (a
 * meeting is the exception, so it wins), and free time in the gaps.
 */
export function buildRibbon(
  now: Date,
  blocks: UsualBlock[],
  cards: TodayCards | null,
  plan?: DayPlan
): RibbonSlot[] {
  const today = JS_DAYS[now.getDay()];
  const usual = (plan ? plan.blocks : blocks.filter((block) => block.days.includes(today))).map((block) => {
    const start = toMinutes(block.start);
    const end = toMinutes(block.end);
    const overnight = end <= start;
    return {
      start,
      end: overnight ? RIBBON_END : end,
      title: block.label,
      until: overnight ? end : undefined,
      source: (plan ? 'today' : 'week') as RibbonSlot['source'],
    };
  });
  const meetings = cards
    ? todaysEvents(cards).flatMap(({ meeting, start }) =>
        start === null ? [] : [{ start, end: start + MEETING_MINUTES, source: 'calendar' as const, title: eventName(meeting.event) }]
      )
    : [];
  const first = Math.min(RIBBON_START, ...usual.map((item) => item.start), ...meetings.map((item) => item.start));
  const busy = [...usual, ...meetings.map((item) => ({ ...item, meeting: true }))].sort((a, b) => a.start - b.start);

  const slots: RibbonSlot[] = [];
  let cursor = first;
  busy.forEach((item, index) => {
    const start = Math.max(item.start, cursor);
    // A meeting cuts in; a usual block picks up again after it.
    const nextMeeting = busy.slice(index + 1).find((other) => 'meeting' in other && other.start < item.end);
    const end = Math.min(item.end, nextMeeting ? nextMeeting.start : item.end, RIBBON_END);
    if (end <= start) return;
    if (start > cursor) slots.push({ start: cursor, end: start, title: null });
    slots.push({
      start,
      end,
      title: item.title,
      source: item.source,
      ...('until' in item && item.until !== undefined && end === RIBBON_END ? { until: item.until } : {}),
    });
    cursor = end;
  });
  if (cursor < RIBBON_END) slots.push({ start: cursor, end: RIBBON_END, title: null });
  return slots;
}

/** The sentence at the top of the ribbon: where the user is, and until when. */
export function ribbonHeadline(slots: RibbonSlot[], minutes: number): string {
  const current = slots.find((slot) => minutes >= slot.start && minutes < slot.end);
  if (current?.title) return `${current.title} until ${clock12(current.until ?? current.end)}`;
  const next = slots.find((slot) => slot.title && slot.start > minutes);
  if (next) return `Free until ${clock12(next.start)}`;
  return slots.some((slot) => slot.title) ? 'Free for the rest of the day' : 'Free all day';
}

export function slotLabel(slot: RibbonSlot): string {
  return `${slot.title ?? 'Free'} · ${slotHours(slot)}`;
}

function slotHours(slot: RibbonSlot): string {
  return `${clock12(slot.start)} to ${clock12(slot.until ?? slot.end)}`;
}

const SOURCE_WORDS: Record<NonNullable<RibbonSlot['source']>, string> = {
  week: 'Your usual week',
  today: 'Changed for today',
  calendar: 'On your calendar',
};

function lengthWords(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** What someone reads after tapping a part of the day. */
export function slotDetail(slot: RibbonSlot): string {
  const end = slot.until !== undefined ? slot.end + slot.until : slot.end;
  const parts = [slotHours(slot), lengthWords(end - slot.start)];
  if (slot.until !== undefined) parts.push('ends tomorrow');
  if (slot.source) parts.push(SOURCE_WORDS[slot.source]);
  return parts.join(' · ');
}

const isFull = (tile: BoardTile) =>
  tile.size === 'calm' || tile.size === 'hero' || tile.size === 'wide';

/**
 * Lays tiles into rows, in order. Half-width tiles pair up: two squares, two smalls, or a
 * square beside two stacked smalls. One left over takes the whole row, so nothing ever sits
 * beside a hole.
 */
export function packRows(tiles: BoardTile[]): BoardRow[] {
  const rows: BoardRow[] = [];
  let waiting: BoardTile[] = [];

  const flush = () => {
    while (waiting.length) {
      const [first, ...rest] = waiting;
      const nextSquare = rest.findIndex((tile) => tile.size === 'square');
      const smalls = rest.filter((tile) => tile.size === 'small');
      if (first.size === 'square' && nextSquare >= 0) {
        const right = rest[nextSquare];
        rows.push({ type: 'pair', left: first, right });
        waiting = rest.filter((tile) => tile !== right);
      } else if (first.size === 'square' && smalls.length >= 2) {
        rows.push({ type: 'stack', square: first, top: smalls[0], bottom: smalls[1] });
        waiting = rest.filter((tile) => tile !== smalls[0] && tile !== smalls[1]);
      } else if (rest.length) {
        rows.push({ type: 'pair', left: first, right: rest[0] });
        waiting = rest.slice(1);
      } else {
        rows.push({ type: 'one', tile: first });
        waiting = [];
      }
    }
  };

  for (const tile of tiles) {
    if (isFull(tile)) {
      flush();
      rows.push({ type: 'one', tile });
    } else {
      waiting.push(tile);
    }
  }
  flush();
  return rows;
}
