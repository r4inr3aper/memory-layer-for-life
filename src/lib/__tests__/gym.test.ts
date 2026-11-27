import {
  canTick,
  countSets,
  dayBody,
  dayLabel,
  type DraftExercise,
  type DraftSet,
  emptySet,
  parseNumber,
  recentDays,
  setBody,
  setFromSaved,
  setsFromTarget,
} from '@/lib/gym';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(() => Promise.resolve()),
  removeItem: jest.fn(() => Promise.resolve()),
}));
jest.mock('@/lib/outbox', () => ({ send: jest.fn(() => Promise.resolve()) }));
jest.mock('@/lib/api/client', () => ({ apiRequest: jest.fn() }));

const row = (values: Partial<DraftSet>): DraftSet => ({ ...emptySet(), ...values });

describe('what counts as a set', () => {
  it('leaves out a suggestion nobody ticked or typed', () => {
    expect(setBody('weight', row({ weight: '80', reps: '8', done: false }))).toBeNull();
  });

  it('turns a ticked row into kilos and reps', () => {
    expect(setBody('weight', row({ weight: '82,5', reps: '8', done: true }))).toEqual({
      reps: 8,
      weight_kg: 82.5,
      rpe: null,
    });
  });

  it('needs reps, but not a weight, for bodyweight work', () => {
    expect(setBody('body', row({ reps: '12', done: true }))).toEqual({ reps: 12, weight_kg: null, rpe: null });
    expect(setBody('body', row({ weight: '10', done: true }))).toBeNull();
  });

  it('stores cardio minutes as seconds and kilometres as metres', () => {
    expect(setBody('cardio', row({ time: '20', km: '3.2', done: true }))).toEqual({
      duration_seconds: 1200,
      distance_m: 3200,
      rpe: null,
    });
  });

  it('refuses reps that are not whole numbers', () => {
    expect(canTick('weight', row({ weight: '80', reps: '8.5' }))).toBe(false);
    expect(canTick('weight', row({ weight: '80', reps: '8' }))).toBe(true);
  });

  it('keeps an effort rating that came from chat', () => {
    const saved = setFromSaved('weight', { reps: 5, weight_kg: 100, rpe: 9 });
    expect(setBody('weight', saved)).toEqual({ reps: 5, weight_kg: 100, rpe: 9 });
  });
});

describe('the day as sent', () => {
  const exercise = (name: string, sets: DraftSet[]): DraftExercise => ({
    id: name,
    key: name,
    name,
    measure: 'weight',
    sets,
  });

  it('drops exercises where nothing was done', () => {
    const body = dayBody({
      exercises: [
        exercise('Bench press', [row({ weight: '80', reps: '8', done: true }), row({ weight: '80', reps: '8' })]),
        exercise('Squat', [row({ weight: '100', reps: '5' })]),
      ],
      feel: 'strong',
      note: '  ',
    });
    expect(body.exercises.map((item) => item.name)).toEqual(['Bench press']);
    expect(countSets(body)).toBe(1);
    expect(body.note).toBeNull();
  });
});

describe('suggestions', () => {
  it('offers as many rows as last time, none of them done', () => {
    const sets = setsFromTarget('weight', {
      text: '82.5 kg × 6–8',
      why: '',
      sets: 3,
      weight_kg: 82.5,
      reps: 6,
      duration_seconds: null,
      distance_m: null,
    });
    expect(sets).toHaveLength(3);
    expect(sets.every((set) => !set.done && set.weight === '82.5' && set.reps === '6')).toBe(true);
    expect(new Set(sets.map((set) => set.id)).size).toBe(3);
  });

  it('starts an exercise never done before with one empty row', () => {
    const sets = setsFromTarget('weight', null);
    expect(sets).toHaveLength(1);
    expect(sets[0].weight).toBe('');
  });
});

describe('dates and numbers', () => {
  const monday = new Date(2026, 10, 9, 18);

  it('names the recent days', () => {
    expect(dayLabel('2026-11-09', monday)).toBe('Today');
    expect(dayLabel('2026-11-08', monday)).toBe('Yesterday');
    expect(dayLabel('2026-11-04', monday)).toBe('Wed 4 Nov');
  });

  it('offers the last days ending today', () => {
    expect(recentDays(3, monday)).toEqual(['2026-11-07', '2026-11-08', '2026-11-09']);
  });

  it('reads a decimal comma and rejects what is not a number', () => {
    expect(parseNumber('62,5')).toBe(62.5);
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber(' ')).toBeNull();
  });
});
