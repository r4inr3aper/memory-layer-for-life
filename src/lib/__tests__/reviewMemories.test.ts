import type { MemoryItem } from '@/lib/api/types';
import { chunks, inGroup, REVIEW_GROUPS } from '../reviewMemories';

const of = (memory_type: string) => ({ memory_type }) as MemoryItem;
const group = (id: string) => REVIEW_GROUPS.find((item) => item.id === id)!;

describe('reviewing what an import found', () => {
  it('sorts by what each thing is', () => {
    expect(inGroup(of('idea'), group('ideas'))).toBe(true);
    expect(inGroup(of('task'), group('ideas'))).toBe(false);
    expect(inGroup(of('financial_note'), group('spending'))).toBe(true);
  });

  it('puts every kind in exactly one group besides All', () => {
    for (const kind of ['idea', 'task', 'plan', 'open_loop', 'reflection', 'resource', 'financial_note', 'note', 'semantic_fact', 'something_new']) {
      const homes = REVIEW_GROUPS.filter((item) => item.kinds !== null && inGroup(of(kind), item));
      expect(homes).toHaveLength(1);
    }
  });

  it('sends bulk changes in batches the server accepts', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
