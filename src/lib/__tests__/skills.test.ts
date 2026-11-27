import type { Skill } from '@/lib/api/types';
import {
  filterSkills,
  matchCommand,
  pickerSkills,
  skillGlyph,
  slashQuery,
  visibleText,
} from '@/lib/skills';

function skill(slug: string, title = slug): Skill {
  return {
    slug,
    title,
    tagline: 'A tagline',
    icon: 'chat',
    placeholder: 'Tell me',
    examples: ['An example'],
    apps: [],
  };
}

const SKILLS = [
  skill('reply', 'What Do I Say?'),
  skill('receipts', 'Reality Check'),
  skill('scam', 'Is This a Scam?'),
];

describe('slashQuery', () => {
  it('reads what follows the slash while a command is being typed', () => {
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/RE')).toBe('re');
    expect(slashQuery('/hard-talk')).toBe('hard-talk');
  });

  it('stays out of the way of ordinary messages', () => {
    expect(slashQuery('')).toBeNull();
    expect(slashQuery('hello')).toBeNull();
    expect(slashQuery('and/or')).toBeNull();
    expect(slashQuery('/refund the airline')).toBeNull();
    expect(slashQuery('/usr/bin')).toBeNull();
  });
});

describe('filterSkills', () => {
  it('keeps the whole list for an empty query', () => {
    expect(filterSkills(SKILLS, '')).toEqual(SKILLS);
  });

  it('matches the start of the command or the name, in catalog order', () => {
    expect(filterSkills(SKILLS, 're').map((item) => item.slug)).toEqual(['reply', 'receipts']);
    expect(filterSkills(SKILLS, 'SCAM').map((item) => item.slug)).toEqual(['scam']);
    expect(filterSkills(SKILLS, 'check').map((item) => item.slug)).toEqual(['receipts']);
    expect(filterSkills(SKILLS, 'say').map((item) => item.slug)).toEqual(['reply']);
    expect(filterSkills(SKILLS, 'zzz')).toEqual([]);
  });
});

describe('pickerSkills', () => {
  const closed = { skills: SKILLS, text: '', isOpen: false, dismissedText: null };

  it('is closed for ordinary text', () => {
    expect(pickerSkills({ ...closed, text: 'hello' })).toEqual([]);
    expect(pickerSkills(closed)).toEqual([]);
  });

  it('opens from the button with the whole list, even over text', () => {
    expect(pickerSkills({ ...closed, isOpen: true })).toEqual(SKILLS);
    expect(pickerSkills({ ...closed, isOpen: true, text: 'hello' })).toEqual(SKILLS);
  });

  it('opens on a typed slash and narrows as the user types', () => {
    expect(pickerSkills({ ...closed, text: '/' })).toEqual(SKILLS);
    expect(pickerSkills({ ...closed, text: '/sc' }).map((item) => item.slug)).toEqual(['scam']);
  });

  it('stays closed on the text it was dismissed on, then opens when the text changes', () => {
    expect(pickerSkills({ ...closed, text: '/sc', dismissedText: '/sc' })).toEqual([]);
    expect(pickerSkills({ ...closed, text: '/s', dismissedText: '/sc' })).toHaveLength(2);
  });

  it('has nothing to show when a typed command matches nothing', () => {
    expect(pickerSkills({ ...closed, text: '/zzz' })).toEqual([]);
  });

  it('shows the whole list from the button when the typed text matches nothing', () => {
    expect(pickerSkills({ ...closed, text: '/zzz', isOpen: true })).toEqual(SKILLS);
  });

  it('is closed until the catalog has loaded', () => {
    expect(pickerSkills({ ...closed, skills: [], isOpen: true })).toEqual([]);
  });
});

describe('visibleText', () => {
  const note = { slug: 'receipts', title: 'Reality Check' };

  it('hides the command of a skill sent with nothing typed', () => {
    expect(visibleText({ text: '/receipts', skill: note })).toBe('');
  });

  it('keeps what the user typed', () => {
    expect(visibleText({ text: 'the gym', skill: note })).toBe('the gym');
    expect(visibleText({ text: '/receipts' })).toBe('/receipts');
    expect(visibleText({ text: '/refund', skill: note })).toBe('/refund');
  });
});

describe('matchCommand', () => {
  it('turns a finished command into the skill and the rest of the text', () => {
    const match = matchCommand('/Scam is this real?\nsecond line', SKILLS);
    expect(match?.skill.slug).toBe('scam');
    expect(match?.text).toBe('is this real?\nsecond line');
  });

  it('turns the skill on as soon as the space is typed', () => {
    expect(matchCommand('/reply ', SKILLS)?.text).toBe('');
  });

  it('waits for the space, and leaves unknown commands as text', () => {
    expect(matchCommand('/reply', SKILLS)).toBeNull();
    expect(matchCommand('/nope hello', SKILLS)).toBeNull();
    expect(matchCommand('hello /reply there', SKILLS)).toBeNull();
  });
});

describe('skillGlyph', () => {
  it('gives every skill a color of its own', () => {
    const keys = ['chat', 'explain', 'compass', 'shop', 'brain', 'calendar', 'shield', 'alert', 'handshake', 'briefcase', 'speech', 'receipt', 'sos'];
    expect(new Set(keys.map((key) => skillGlyph(key).color)).size).toBe(keys.length);
  });

  it('draws a skill the server added after this build shipped', () => {
    expect(skillGlyph('chat')).toBeDefined();
    expect(skillGlyph('something-new').icon).toBeDefined();
  });
});
