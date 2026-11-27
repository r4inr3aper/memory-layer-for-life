/**
 * The skills, by what is going on in someone's life. People know "I can't decide", not that
 * they need a skill called Should I. A skill the app has not heard of still shows, under
 * More, so a new one needs no app release.
 */

import type { TileColor } from '@/constants/colors';
import type { Skill } from '@/lib/api/types';

export interface SkillGroup {
  title: string;
  skills: { skill: Skill; color: TileColor }[];
  /** Quiet groups sit at the end, in small tiles. */
  quiet?: boolean;
}

const GROUPS: { title: string; slugs: Record<string, TileColor>; quiet?: boolean }[] = [
  {
    title: 'Think it through',
    slugs: { decide: 'indigo', dump: 'lilac', receipts: 'peacock' },
  },
  {
    title: 'Say the right thing',
    slugs: { reply: 'mint', hardtalk: 'rani' },
  },
  {
    title: 'Get ready',
    slugs: { prep: 'marigold', apply: 'sky', negotiate: 'peach' },
  },
  {
    title: 'Figure it out',
    slugs: { explain: 'paper', shop: 'parrot' },
  },
  {
    title: 'Just in case',
    slugs: { sos: 'ink', scam: 'chilli', refund: 'mono' },
    quiet: true,
  },
];

export function groupSkills(skills: Skill[]): SkillGroup[] {
  const known = new Set(GROUPS.flatMap((group) => Object.keys(group.slugs)));
  const groups: SkillGroup[] = GROUPS.map((group) => ({
    title: group.title,
    quiet: group.quiet,
    skills: Object.entries(group.slugs).flatMap(([slug, color]) => {
      const skill = skills.find((item) => item.slug === slug);
      return skill ? [{ skill, color }] : [];
    }),
  }));
  const others = skills.filter((skill) => !known.has(skill.slug));
  if (others.length) {
    groups.splice(groups.length - 1, 0, {
      title: 'More',
      skills: others.map((skill) => ({ skill, color: 'lilac' })),
    });
  }
  return groups.filter((group) => group.skills.length > 0);
}
