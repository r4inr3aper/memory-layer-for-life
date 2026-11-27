import { buildRows, dayLabel, routineResultParts } from '@/lib/messageRows';
import type { ChatMessage } from '@/types';

const reality = { slug: 'receipts', title: 'Reality Check' };
const deal = { slug: 'negotiate', title: 'Better Deal' };

function user(skill?: typeof reality): ChatMessage {
  return { id: 'u', sender: 'user', text: 'hi', timestamp: '', skill };
}
function reply(skill?: typeof reality): ChatMessage {
  return { id: 'a', sender: 'agent', text: 'hello', timestamp: '', skill };
}

describe('buildRows', () => {
  it('spaces messages by who sent them', () => {
    expect(buildRows([user(), user(), reply()]).map((row) => row.gap)).toEqual([
      'first',
      'same',
      'new',
    ]);
  });

  it('tags the first message of a run in a skill, not its follow-ups', () => {
    const rows = buildRows([user(reality), reply(reality), user(reality), reply(reality)]);
    expect(rows.map((row) => row.showSkillTag)).toEqual([true, false, false, false]);
  });

  it('tags again when the skill changes, or comes back after a break', () => {
    const rows = buildRows([user(reality), user(deal), user(), user(deal)]);
    expect(rows.map((row) => row.showSkillTag)).toEqual([true, true, false, true]);
  });

  it('never labels a reply to a message that already shows the skill', () => {
    const rows = buildRows([user(reality), reply(reality)]);
    expect(rows[1].showSkillLabel).toBe(false);
  });

  it('labels the reply when Zoop opened the skill itself', () => {
    const rows = buildRows([user(), reply(deal), user(deal), reply(deal)]);
    expect(rows.map((row) => row.showSkillLabel)).toEqual([false, true, false, false]);
  });

  it('puts a divider above the first message of each day', () => {
    const now = new Date(2026, 10, 7, 21, 0);
    const at = (day: number, hour: number) => new Date(2026, 10, day, hour).toISOString();
    const rows = buildRows(
      [
        { ...user(), createdAt: at(5, 9) },
        { ...reply(), createdAt: at(5, 9) },
        { ...user(), createdAt: at(7, 8) },
        { ...reply(), createdAt: at(7, 8) },
      ],
      now
    );
    expect(rows.map((row) => row.day)).toEqual(['Thursday', null, 'Today', null]);
  });

  it("starts each of Zoop's turns with its name, not every message of one", () => {
    const rows = buildRows([user(), reply(), reply(), user(), reply()]);
    expect(rows.map((row) => row.showAuthor)).toEqual([false, true, false, false, true]);
  });

  it('starts a new turn on a new day, even from the same sender', () => {
    const rows = buildRows([
      { ...reply(), createdAt: new Date(2026, 10, 5, 9).toISOString() },
      { ...reply(), createdAt: new Date(2026, 10, 6, 9).toISOString() },
    ]);
    expect(rows.map((row) => row.gap)).toEqual(['first', 'new']);
    expect(rows[1].showAuthor).toBe(true);
  });
});

describe('dayLabel', () => {
  const now = new Date(2026, 10, 7, 12, 0);
  it('names recent days and dates older ones', () => {
    expect(dayLabel(new Date(2026, 10, 7, 1).toISOString(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 10, 6, 23).toISOString(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 10, 2, 9).toISOString(), now)).toBe('Monday');
    expect(dayLabel(new Date(2026, 9, 20, 9).toISOString(), now)).toBe('Tue 20 Oct');
    expect(dayLabel(new Date(2025, 9, 20, 9).toISOString(), now)).toBe('Mon 20 Oct 2025');
  });
});

describe('routineResultParts', () => {
  it('takes the stored words off a result', () => {
    expect(routineResultParts('Scheduled task complete: Morning news\n\n1. Story.')).toEqual({
      failed: false,
      title: 'Morning news',
      body: '1. Story.',
    });
  });

  it('marks a failed run and keeps its reason', () => {
    expect(routineResultParts('Scheduled task failed: News\n\nNo connection.')).toEqual({
      failed: true,
      title: 'News',
      body: 'No connection.',
    });
  });

  it('leaves any other text as the body', () => {
    expect(routineResultParts('Hello')).toEqual({ failed: false, title: '', body: 'Hello' });
  });
});
