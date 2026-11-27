import { duration, seconds, toBars } from '../ownerAnalytics';

const series = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    day: `d${index}`,
    active: index + 1,
    messages: 2,
    new_people: 1,
  }));

describe('the owner chart', () => {
  it('draws a bar a day for a month', () => {
    expect(toBars(series(30), 'messages')).toHaveLength(30);
  });

  it('draws whole weeks ending today for longer ranges', () => {
    const bars = toBars(series(90), 'messages');
    expect(bars).toHaveLength(12);
    expect(bars[bars.length - 1]).toEqual({ start: 'd83', value: 14, days: 7 });
  });

  it('never adds people up across days, because the same person comes back', () => {
    expect(toBars(series(90), 'active').at(-1)?.value).toBe(90);
  });

  it('writes times the way people read them', () => {
    expect(seconds(null)).toBe('–');
    expect(seconds(420)).toBe('420 ms');
    expect(seconds(2400)).toBe('2.4 s');
    expect(duration(45)).toBe('45 s');
    expect(duration(300)).toBe('5 min');
  });
});
