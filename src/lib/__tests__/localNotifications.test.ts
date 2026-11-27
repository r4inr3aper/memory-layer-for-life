import type { LifeOverview, MemoryItem, Schedule } from '@/lib/api/types';
import { planNotifications } from '@/lib/localNotifications';

jest.mock('expo-router', () => ({ router: {} }));
jest.mock('@/context/ToastContext', () => ({ showToast: jest.fn() }));
jest.mock('@/lib/api/life', () => ({ closeItem: jest.fn(), scheduleItem: jest.fn() }));
jest.mock('@/lib/api/client', () => ({ getErrorMessage: jest.fn() }));
jest.mock('@/lib/pushNotifications', () => ({
  ACCENT: '#000000',
  ensureChannel: jest.fn(),
  getPushUnavailableReason: jest.fn(),
  loadNotifications: jest.fn(),
}));

const NOW = new Date('2026-11-09T10:00:00Z');
const reminder = (id: string, at: string) =>
  ({ id, title: `Task ${id}`, content: `Task ${id}`, remind_at: at }) as unknown as MemoryItem;
const life = (...items: MemoryItem[]) => ({ reminders: items }) as Pick<LifeOverview, 'reminders'>;
const routine = { id: 'r1', title: 'Morning news', upcoming_runs: ['2026-11-10T08:00:00Z'] } as Schedule;

const base = {
  life: life(reminder('a', '2026-11-09T12:00:00Z')),
  schedules: [routine],
  notificationsOn: true,
  remindersOn: true,
  pushWorks: false,
  now: NOW,
};

describe('what the phone should hold', () => {
  it('holds a future reminder, with its id in the data for Done and Snooze', () => {
    const [first] = planNotifications(base);
    expect(first.title).toBe('Task a');
    expect(first.channelId).toBe('reminders');
    expect(first.data).toEqual({ kind: 'reminder', memory_id: 'a' });
    expect(first.withActions).toBe(true);
  });

  it('keeps a sensitive reminder off the lock screen', () => {
    const secret = { ...reminder('s', '2026-11-09T12:00:00Z'), sensitive: true } as MemoryItem;
    const [first] = planNotifications({ ...base, schedules: [], life: life(secret) });
    expect(first.title).toBe('A private reminder');
    expect(first.body).toBe('Open Zoop to see it.');
  });

  it('changes its id when the time changes, so a moved reminder is rescheduled', () => {
    const before = planNotifications(base)[0].identifier;
    const after = planNotifications({ ...base, life: life(reminder('a', '2026-11-09T15:00:00Z')) })[0].identifier;
    expect(after).not.toBe(before);
  });

  it('skips a time already gone', () => {
    const plan = planNotifications({ ...base, schedules: [], life: life(reminder('a', '2026-11-09T09:00:00Z')) });
    expect(plan).toEqual([]);
  });

  it('holds nothing when notifications are off', () => {
    expect(planNotifications({ ...base, notificationsOn: false })).toEqual([]);
  });

  it('leaves reminders out when only reminders are off', () => {
    const plan = planNotifications({ ...base, remindersOn: false });
    expect(plan.map((item) => item.channelId)).toEqual(['routines']);
  });

  it('nudges for a routine only while the server cannot push its result', () => {
    expect(planNotifications(base).some((item) => item.channelId === 'routines')).toBe(true);
    expect(planNotifications({ ...base, pushWorks: true }).some((item) => item.channelId === 'routines')).toBe(false);
  });

  it('keeps the soonest when there are more than a phone should hold', () => {
    const many = Array.from({ length: 60 }, (_, index) =>
      reminder(String(index), new Date(NOW.getTime() + (60 - index) * 60_000).toISOString())
    );
    const plan = planNotifications({ ...base, schedules: [], life: life(...many) });
    expect(plan).toHaveLength(40);
    expect(plan[0].at.getTime()).toBeLessThan(plan[39].at.getTime());
  });
});
