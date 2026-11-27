/**
 * Skill rules with no UI: what a slash in the composer means, and each skill's glyph.
 */

import type { Skill } from '@/lib/api/types';

import {
  Agreement01Icon,
  Alert02Icon,
  Brain01Icon,
  Briefcase01Icon,
  BubbleChatIcon,
  Calendar03Icon,
  ComplaintIcon,
  Compass01Icon,
  FileSearchIcon,
  Invoice01Icon,
  Shield01Icon,
  ShoppingBag01Icon,
  SirenIcon,
  SparklesIcon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@hugeicons/react-native';
import { Hues } from '@/constants/colors';

interface SkillGlyph {
  icon: IconSvgElement;
  color: string;
}

// One iOS system color each, in catalog order, so no two skills in the list look alike.
const GLYPHS: Record<string, SkillGlyph> = {
  chat: { icon: BubbleChatIcon, color: Hues.blue },
  explain: { icon: FileSearchIcon, color: Hues.orange },
  compass: { icon: Compass01Icon, color: Hues.purple },
  shop: { icon: ShoppingBag01Icon, color: Hues.teal },
  brain: { icon: Brain01Icon, color: Hues.pink },
  calendar: { icon: Calendar03Icon, color: Hues.mint },
  shield: { icon: Shield01Icon, color: Hues.green },
  alert: { icon: Alert02Icon, color: Hues.yellow },
  handshake: { icon: Agreement01Icon, color: Hues.indigo },
  briefcase: { icon: Briefcase01Icon, color: Hues.brown },
  speech: { icon: ComplaintIcon, color: Hues.cyan },
  receipt: { icon: Invoice01Icon, color: Hues.gray },
  sos: { icon: SirenIcon, color: Hues.red },
};

const FALLBACK_GLYPH: SkillGlyph = { icon: SparklesIcon, color: Hues.blue };

/** A server can name a glyph this build does not have yet, so a new skill still draws. */
export function skillGlyph(key: string): SkillGlyph {
  return GLYPHS[key] ?? FALLBACK_GLYPH;
}

/** What follows the slash while the user is typing a command, or `null` when they are not. */
export function slashQuery(text: string): string | null {
  const match = /^\/([a-z0-9-]*)$/i.exec(text);
  return match ? match[1].toLowerCase() : null;
}

/** Skills whose command, or any word of whose name, starts with what was typed. */
export function filterSkills(skills: Skill[], query: string): Skill[] {
  const typed = query.trim().toLowerCase();
  if (!typed) {
    return skills;
  }
  return skills.filter(
    (skill) =>
      skill.slug.startsWith(typed) ||
      skill.title
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .some((word) => word.startsWith(typed)),
  );
}

interface PickerInput {
  skills: Skill[];
  text: string;
  /** Opened with the slash button. */
  isOpen: boolean;
  /** The text the user closed the picker on: it stays closed until the text changes. */
  dismissedText: string | null;
}

/** The skills the picker shows. An empty list means it is closed. */
export function pickerSkills({ skills, text, isOpen, dismissedText }: PickerInput): Skill[] {
  const query = slashQuery(text);
  const matches = query === null ? skills : filterSkills(skills, query);
  if (isOpen) {
    return matches.length > 0 ? matches : skills;
  }
  return query === null || dismissedText === text ? [] : matches;
}

/**
 * The words of a message to show. A skill sent with nothing typed is stored as its command
 * (a message cannot be empty), and the bubble shows the skill's tag instead.
 */
export function visibleText(message: { text: string; skill?: { slug: string } }): string {
  return message.skill && message.text === `/${message.skill.slug}` ? '' : message.text;
}

/**
 * A finished command at the start of the message: `/refund the airline` once the space is
 * typed, or pasted whole. The skill turns on and the text carries on without the command.
 */
export function matchCommand(
  text: string,
  skills: Skill[],
): { skill: Skill; text: string } | null {
  const match = /^\/([a-z0-9-]+)\s+([\s\S]*)$/i.exec(text);
  if (!match) {
    return null;
  }
  const slug = match[1].toLowerCase();
  const skill = skills.find((candidate) => candidate.slug === slug);
  return skill ? { skill, text: match[2] } : null;
}
