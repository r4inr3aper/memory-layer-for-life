import type { MindMap, MindThought } from '@/lib/api/types';
import {
  hasMap,
  kindCount,
  kindLabel,
  layoutConstellation,
  questionPrompt,
  canBecomeTask,
  canLetGo,
  thoughtActions,
  readLabel,
  stepPrompt,
} from '@/lib/mind';

function thought(id: string, kind = 'idea'): MindThought {
  return { id, kind, title: `Thought ${id}`, created_at: '2026-10-01T09:00:00Z', done: false };
}

const EMPTY: MindMap = {
  thought_count: 0,
  kinds: [],
  enough: false,
  stale: false,
  updated_at: null,
  portrait: null,
  themes: [],
  links: [],
  shifts: [],
  quote: null,
  next_step: null,
  questions: [],
};

const MAP: MindMap = {
  ...EMPTY,
  thought_count: 6,
  enough: true,
  themes: [
    { name: 'Feeding people', line: 'x', thoughts: [thought('a'), thought('b')] },
    { name: 'Work and learning', line: 'y', thoughts: [thought('c', 'reflection'), thought('d')] },
  ],
  links: [{ first: thought('a'), second: thought('e'), why: 'z' }],
  shifts: [{ before: thought('c'), after: thought('d'), line: 'w' }],
};

describe('kind labels', () => {
  it('names kinds the way people talk', () => {
    expect(kindLabel('reflection')).toBe('Feeling');
    expect(kindLabel('open_loop')).toBe('Question');
    expect(kindLabel('something_new')).toBe('Thought');
    expect(kindCount('idea', 14)).toBe('14 ideas');
    expect(kindCount('reflection', 1)).toBe('1 feeling');
  });
});

describe('layoutConstellation', () => {
  it('puts every thought on the map once, inside the box, the same way each time', () => {
    const first = layoutConstellation(MAP, 358, 260);
    const again = layoutConstellation(MAP, 358, 260);

    expect(first.stars.map((star) => star.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(first).toEqual(again);
    for (const star of first.stars) {
      expect(star.x).toBeGreaterThan(0);
      expect(star.x).toBeLessThan(358);
      expect(star.y).toBeGreaterThan(0);
      expect(star.y).toBeLessThan(260);
    }
  });

  it('draws a line for each link and shift, and leaves unthemed thoughts in the middle', () => {
    const layout = layoutConstellation(MAP, 358, 260);
    expect(layout.lines.map((line) => line.kind)).toEqual(['link', 'shift']);
    expect(layout.stars.find((star) => star.id === 'e')?.theme).toBeNull();
    expect(layout.centers).toHaveLength(2);
  });
});

describe('hasMap', () => {
  it('is false until something passed the checks', () => {
    expect(hasMap(EMPTY)).toBe(false);
    expect(hasMap(MAP)).toBe(true);
  });
});

describe('prompts', () => {
  it('carries the thought and the step into the chat', () => {
    const pointer = { thought: thought('a'), text: 'Text three friends a date.' };
    expect(stepPrompt(pointer)).toContain('"Thought a"');
    expect(stepPrompt(pointer)).toContain('Text three friends a date.');
    expect(questionPrompt({ ...pointer, text: 'Big agency or small studio?' })).toContain(
      'Big agency or small studio?'
    );
  });
});

describe('readLabel', () => {
  const now = new Date('2026-11-07T12:00:00Z');
  it('says how long ago the thoughts were read', () => {
    expect(readLabel(null, now)).toBeNull();
    expect(readLabel('2026-11-07T11:59:40Z', now)).toBe('Read just now');
    expect(readLabel('2026-11-07T11:20:00Z', now)).toBe('Read 40 min ago');
    expect(readLabel('2026-11-07T10:00:00Z', now)).toBe('Read 2 hours ago');
    expect(readLabel('2026-11-05T12:00:00Z', now)).toBe('Read 2 days ago');
  });
});

describe('what can be done with a thought', () => {
  const titles = (kind: string) => thoughtActions(kind, 'it').map((action) => action.title);

  it('offers what suits its kind', () => {
    expect(titles('idea')).toEqual(['Say it clearly', 'Find a first step']);
    expect(titles('decision')).toEqual(['Why did I decide this?', 'Has it worked out?']);
    expect(titles('open_loop')).toEqual(['Think it through', 'Say it clearly']);
    expect(titles('goal')).toEqual(['Find a first step', 'Say it clearly']);
  });

  it('asks what, never why, about a feeling', () => {
    const prompts = thoughtActions('reflection', 'it').map((action) => action.prompt);
    expect(prompts.join(' ')).not.toMatch(/\bwhy\b/i);
    expect(titles('reflection')).toEqual(['Name what I feel', 'What do I need?']);
  });

  it('never makes a chore of a feeling or tells it to go away', () => {
    expect(canBecomeTask('reflection')).toBe(false);
    expect(canLetGo('reflection')).toBe(false);
    expect(canBecomeTask('idea')).toBe(true);
    expect(canLetGo('idea')).toBe(true);
  });

  it('puts the words in the message', () => {
    expect(thoughtActions('idea', 'A film club')[0].prompt).toContain('"A film club"');
  });
});
