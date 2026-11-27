import { keysForWrite } from '@/lib/sync';

jest.mock('@/lib/api/client', () => ({ setWriteListener: jest.fn() }));
jest.mock('@/lib/query', () => ({
  queryClient: { invalidateQueries: jest.fn() },
  queryKeys: {
    life: ['life'],
    today: ['today'],
    mind: ['mind'],
    mindThoughts: ['mindThoughts'],
    thoughts: ['thought'],
    memoriesToReview: ['memoriesToReview'],
    memoryCount: ['memoryCount'],
    story: ['story'],
    me: ['me'],
    usage: ['usage'],
    schedules: ['schedules'],
    followUps: ['followUps'],
    hand: ['hand'],
    channels: ['channels'],
    chats: ['chats'],
    gym: ['gym'],
    owner: ['owner'],
    usualWeek: ['usualWeek'],
  },
}));

const names = (path: string) => keysForWrite(path).map((key) => (key as string[])[0]);

describe('what a write refreshes', () => {
  it('shows a deleted task as gone on every screen that lists it', () => {
    expect(names('/me/memories/abc/drop')).toEqual(
      expect.arrayContaining(['life', 'today', 'memoryCount', 'story'])
    );
  });

  it('refreshes the gym, whichever part of it changed', () => {
    expect(names('/gym/days/2026-11-09')).toContain('gym');
    expect(names('/gym/height')).toContain('gym');
  });

  it('refreshes Today when a routine or a follow-up changes', () => {
    expect(names('/schedules/1')).toContain('today');
    expect(names('/follow-ups/1/close')).toContain('today');
  });

  it('refreshes the chat list when a chat changes', () => {
    expect(names('/threads/1')).toEqual(['chats']);
  });

  it('ignores the query string and addresses nobody reads', () => {
    expect(names('/gym/days/2026-11-09?x=1')).toContain('gym');
    expect(names('/analytics/events')).toEqual([]);
  });
});
