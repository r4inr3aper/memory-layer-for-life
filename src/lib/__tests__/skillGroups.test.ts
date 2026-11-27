import type { Skill } from '@/lib/api/types';
import { groupSkills } from '@/lib/skillGroups';

const skill = (slug: string) => ({ slug, title: slug }) as Skill;

describe('skills by situation', () => {
  it('leads with what is going on, not with money', () => {
    const groups = groupSkills(['refund', 'decide', 'reply', 'sos'].map(skill));

    expect(groups[0].title).toBe('Think it through');
    expect(groups.findIndex((group) => group.title === 'Just in case')).toBe(groups.length - 1);
  });

  it('keeps getting money back quiet, at the very end', () => {
    const groups = groupSkills(['refund', 'decide'].map(skill));
    const last = groups[groups.length - 1];

    expect(last.quiet).toBe(true);
    expect(last.skills.map((entry) => entry.skill.slug)).toEqual(['refund']);
  });

  it('never has a group called anything about being owed', () => {
    expect(JSON.stringify(groupSkills([skill('refund')]))).not.toMatch(/owes/i);
  });

  it('still shows a skill this build has not heard of', () => {
    const groups = groupSkills(['decide', 'brand-new'].map(skill));

    expect(groups.flatMap((group) => group.skills).map((entry) => entry.skill.slug)).toContain(
      'brand-new'
    );
  });

  it('leaves out a group with nothing in it', () => {
    expect(groupSkills([skill('decide')]).map((group) => group.title)).toEqual([
      'Think it through',
    ]);
  });
});
