import type { FollowUp, Hand, MemoryItem, Move, TodayCards, UsualBlock, WeekdayName } from '@/lib/api/types';
import { buildRibbon, ribbonHeadline, slotDetail, slotLabel } from '@/lib/todayBoard';
import {
  type BoardInput,
  type BoardTile,
  buildBoard,
  dayMode,
  eventMinutes,
  eventName,
  packRows,
} from '@/lib/todayBoard';

const TODAY = '2026-11-05';
const at = (hours: number, minutes = 0, day = 5) => new Date(2026, 10, day, hours, minutes);

const memory = (overrides: Partial<MemoryItem> = {}): MemoryItem =>
  ({
    id: 'm1',
    content: 'Send the deck',
    title: 'Send the deck',
    due_on: null,
    created_at: '2026-10-01T10:00:00Z',
    ...overrides,
  }) as MemoryItem;

const cards = (overrides: Partial<TodayCards> = {}): TodayCards => ({
  today: TODAY,
  timezone: 'UTC',
  next_actions: [],
  promises: [],
  meetings: [],
  resurface: null,
  to_confirm: [],
  review_count: 0,
  ...overrides,
});

const meeting = (name: string, time: string, day = TODAY) => ({
  event: memory({ id: name, content: `${name} (Thu 5 Nov at ${time})`, title: name, due_on: day }),
  people: [],
  related: [],
});

const move = (kind: Move['kind'], id = kind): Move => ({
  id,
  kind,
  title: 'A fact',
  detail: 'A detail',
  why: null,
  play_label: 'Tell me more',
  skill: null,
  prompt: null,
  seconds: kind === 'pause' ? 60 : null,
});

const hand = (): Hand => ({
  day: TODAY,
  cards: [move('pause')],
  dealt: 5,
  played: 0,
  spark: move('spark'),
  more_sparks: [],
  moods: [],
  has_played_before: true,
});

const input = (overrides: Partial<BoardInput> = {}): BoardInput => ({
  now: at(9),
  cards: cards(),
  followUps: [],
  hand: hand(),
  doneToday: 0,
  quests: null,
  firstName: 'Meera',
  ...overrides,
});

const kinds = (tiles: BoardTile[]) => tiles.map((tile) => tile.kind);

describe('the day', () => {
  it('turns with the hour', () => {
    expect(dayMode(at(9))).toBe('plan');
    expect(dayMode(at(14))).toBe('now');
    expect(dayMode(at(21))).toBe('close');
  });
});

const followUp = (overrides: Partial<FollowUp> = {}): FollowUp =>
  ({ id: 'f1', title: 'App Store review', status: 'open', latest: null, created_at: '2026-10-01T10:00:00Z', ...overrides }) as FollowUp;

describe('what Today shows', () => {
  it('gives a calm day one huge tile and a fact', () => {
    const { tiles } = buildBoard(input());
    expect(kinds(tiles)).toEqual(['headline', 'spark']);
    expect(tiles[0].size).toBe('calm');
  });

  it('fills a quiet day with what has been on your mind', () => {
    const day = cards({ on_your_mind: [memory({ title: 'Leaving my job' })] });
    const { tiles } = buildBoard(input({ cards: day }));
    expect(kinds(tiles)).toEqual(['headline', 'thought', 'spark']);
    expect(tiles[0].size).toBe('hero');
  });

  it('never shows more than five tiles', () => {
    const busy = cards({
      next_actions: [memory({ due_on: TODAY })],
      meetings: [meeting('Standup', '11:00')],
    });
    const thinking = cards({
      ...busy,
      on_your_mind: [memory({ id: 'a' }), memory({ id: 'b' })],
      resurface: memory({ id: 'c' }),
    });
    expect(buildBoard(input({ cards: thinking, followUps: [followUp()] })).tiles).toHaveLength(5);
    expect(buildBoard(input({ now: at(14), cards: thinking })).tiles.length).toBeLessThanOrEqual(5);
  });

  it('leads the morning with what the day hangs on', () => {
    const day = cards({ next_actions: [memory({ due_on: TODAY })], meetings: [meeting('Standup', '11:00')] });
    expect(kinds(buildBoard(input({ cards: day })).tiles)).toEqual(['headline', 'meeting', 'next']);
  });

  it('leads the afternoon with what is about to happen', () => {
    const day = cards({ meetings: [meeting('Standup', '15:00')] });
    const [hero] = buildBoard(input({ now: at(14, 30), cards: day })).tiles;
    expect(hero).toMatchObject({ kind: 'meeting', title: 'Standup' });
  });

  it('does not lead with a meeting that has passed', () => {
    const day = cards({ meetings: [meeting('Standup', '11:00')] });
    expect(buildBoard(input({ now: at(14), cards: day })).tiles[0].kind).toBe('headline');
  });

  it('closes the evening with what got done, what slipped, and tomorrow', () => {
    const day = cards({
      next_actions: [memory({ due_on: TODAY }), memory({ id: 'm2', due_on: '2026-11-06' })],
    });
    expect(kinds(buildBoard(input({ now: at(21), cards: day, doneToday: 2 })).tiles)).toEqual([
      'headline',
      'slipped',
      'tomorrow',
    ]);
  });

  it('keeps a quiet evening to one tile', () => {
    expect(kinds(buildBoard(input({ now: at(21) })).tiles)).toEqual(['headline']);
  });

  it('counts what Zoop is staying on', () => {
    const day = cards({ next_actions: [memory({ due_on: TODAY })] });
    const onIt = buildBoard(input({ cards: day, followUps: [followUp()] })).tiles.find((tile) => tile.kind === 'onIt');
    expect(onIt).toMatchObject({ count: 1 });
  });
});

describe('Day 1', () => {
  it('is three quests, grey until done', () => {
    const quests = { told: true, calendar: false, played: false };
    const { tiles } = buildBoard(input({ quests }));
    expect(kinds(tiles)).toEqual(['quest', 'quest', 'quest']);
    expect(tiles[1].color).toBe('mono');
    expect(tiles[0].color).not.toBe('mono');
  });
});

describe('calendar text', () => {
  it('reads the time the backend writes', () => {
    expect(eventMinutes('Standup (Thu 5 Nov at 11:30, at Office)')).toBe(690);
    expect(eventMinutes('Holiday (Thu 5 Nov, all day)')).toBeNull();
  });

  it('shows the name without the date and place', () => {
    expect(eventName(memory({ title: 'Standup (Thu 5 Nov at 11:30)' }))).toBe('Standup');
  });


});

describe('laying tiles out', () => {
  const tile = (key: string, size: BoardTile['size']) =>
    ({ key, size, kind: 'spark', color: 'lilac', move: move('spark') }) as BoardTile;

  it('pairs squares and keeps full tiles on their own', () => {
    const rows = packRows([tile('a', 'hero'), tile('b', 'square'), tile('c', 'square')]);

    expect(rows.map((row) => row.type)).toEqual(['one', 'pair']);
  });

  it('stacks two smalls beside a square', () => {
    const rows = packRows([tile('a', 'square'), tile('b', 'small'), tile('c', 'small')]);

    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe('stack');
  });

  it('never leaves a tile beside a hole', () => {
    const rows = packRows([tile('a', 'square'), tile('b', 'wide')]);

    expect(rows.map((row) => row.type)).toEqual(['one', 'one']);
  });

  it('keeps every tile', () => {
    const tiles = 'abcdefg'.split('').map((key, index) =>
      tile(key, index % 3 === 0 ? 'square' : 'small')
    );
    const shown = packRows(tiles).flatMap((row) =>
      row.type === 'one'
        ? [row.tile]
        : row.type === 'pair'
          ? [row.left, row.right]
          : [row.square, row.top, row.bottom]
    );

    expect(shown.map((item) => item.key).sort()).toEqual('abcdefg'.split(''));
  });
});

describe('the ribbon', () => {
  const WEEKDAYS: WeekdayName[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
  const office: UsualBlock = { label: 'Office', start: '10:00', end: '17:00', days: WEEKDAYS };
  const commute: UsualBlock = { label: 'Commute', start: '17:00', end: '17:30', days: WEEKDAYS };
  const monday = new Date(2026, 10, 9, 8, 0);
  const saturday = new Date(2026, 10, 14, 10, 0);

  it('says when you are next free, and what you are in the middle of', () => {
    const slots = buildRibbon(monday, [office, commute], null);
    expect(ribbonHeadline(slots, 8 * 60)).toBe('Free until 10 am');
    expect(ribbonHeadline(slots, 12 * 60)).toBe('Office until 5 pm');
    expect(ribbonHeadline(slots, 17 * 60 + 10)).toBe('Commute until 5:30 pm');
    expect(ribbonHeadline(slots, 22 * 60)).toBe('Free for the rest of the day');
  });

  it('leaves a weekend free when the week is only Monday to Friday', () => {
    const slots = buildRibbon(saturday, [office], null);
    expect(slots.every((slot) => slot.title === null)).toBe(true);
    expect(ribbonHeadline(slots, 10 * 60)).toBe('Free all day');
  });

  it('lets a meeting cut into the usual block, which picks up after it', () => {
    const cards = {
      today: '2026-11-09',
      meetings: [
        {
          event: { due_on: '2026-11-09', title: 'Standup', content: 'Standup (Mon 9 Nov at 12:00)' },
          people: [],
          related: [],
        },
      ],
      next_actions: [],
    } as unknown as TodayCards;
    const titles = buildRibbon(monday, [office], cards)
      .filter((slot) => slot.title)
      .map((slot) => [slot.title, slot.start, slot.end]);
    expect(titles[0]).toEqual(['Office', 600, 720]);
    expect(titles[1][0]).toContain('Standup');
  });
});

describe('a block that runs past midnight', () => {
  const monday = new Date(2026, 10, 9, 12);
  const plan = { on: '2026-11-09', blocks: [{ label: 'Movie', start: '22:00', end: '01:00' }] };
  const slots = buildRibbon(monday, [], null, plan);
  const movie = slots.find((slot) => slot.title === 'Movie')!;

  it('fills the rest of the day and says when it really ends', () => {
    expect(movie.end).toBe(24 * 60);
    expect(slotLabel(movie)).toBe('Movie · 10 pm to 1 am');
    expect(ribbonHeadline(slots, 22 * 60 + 30)).toBe('Movie until 1 am');
  });

  it('says what a tapped part of the day is', () => {
    expect(slotDetail(movie)).toBe('10 pm to 1 am · 3 h · ends tomorrow · Changed for today');
  });

  it('leaves the free time before it alone', () => {
    expect(ribbonHeadline(slots, 12 * 60)).toBe('Free until 10 pm');
  });
});
