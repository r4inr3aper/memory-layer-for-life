/**
 * "Your mind" in the app (ADR-063): words for a thought's kind, a colour per theme, where each
 * thought sits in the constellation, and what the chat opens with when the user acts on one.
 * Pure functions: nothing here calls the server or a model.
 */

import type { TileColor } from '@/constants/colors';
import type { MindMap, MindPointer, MindThought } from '@/lib/api/types';

const KIND_LABELS: Record<string, { one: string; many: string }> = {
  idea: { one: 'Idea', many: 'ideas' },
  reflection: { one: 'Feeling', many: 'feelings' },
  decision: { one: 'Decision', many: 'decisions' },
  goal: { one: 'Goal', many: 'goals' },
  project: { one: 'Project', many: 'projects' },
  preference: { one: 'Taste', many: 'tastes' },
  open_loop: { one: 'Question', many: 'questions' },
  plan: { one: 'Plan', many: 'plans' },
  intention: { one: 'Intention', many: 'intentions' },
  note: { one: 'Note', many: 'notes' },
};

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind]?.one ?? 'Thought';
}

/** "14 ideas", "1 view". */
export function kindCount(kind: string, count: number): string {
  const label = KIND_LABELS[kind];
  if (!label) return `${count} ${count === 1 ? 'thought' : 'thoughts'}`;
  return `${count} ${count === 1 ? label.one.toLowerCase() : label.many}`;
}

const THEME_COLORS: TileColor[] = ['indigo', 'rani', 'peacock', 'marigold', 'parrot'];

export function themeColor(index: number): TileColor {
  return THEME_COLORS[index % THEME_COLORS.length];
}

export interface StarPoint {
  id: string;
  x: number;
  y: number;
  /** The theme it belongs to, or null for a thought only a link or a shift points at. */
  theme: number | null;
}

export interface Constellation {
  centers: { x: number; y: number; theme: number }[];
  stars: StarPoint[];
  lines: { from: StarPoint; to: StarPoint; kind: 'link' | 'shift' }[];
}

/** A number from a string, the same every time: where a star sits must not jump. */
function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return (value >>> 0) / 4294967295;
}

/**
 * Where everything sits, in a `width` by `height` box: each theme a cluster around its own
 * centre, spread on an ellipse; thoughts outside every theme near the middle; and a line for
 * every link and shift whose two thoughts are on the map.
 */
export function layoutConstellation(map: MindMap, width: number, height: number): Constellation {
  const padding = 34;
  const cx = width / 2;
  const cy = height / 2;
  const rx = Math.max(0, width / 2 - padding - 22);
  const ry = Math.max(0, height / 2 - padding - 12);
  const count = map.themes.length;
  const centers = map.themes.map((theme, index) => {
    if (count === 1) return { x: cx, y: cy, theme: index };
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count + 0.35;
    return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle), theme: index };
  });

  const stars = new Map<string, StarPoint>();
  map.themes.forEach((theme, themeIndex) => {
    const center = centers[themeIndex];
    theme.thoughts.forEach((thought, index) => {
      if (stars.has(thought.id)) return;
      const angle = (index * 2 * Math.PI) / theme.thoughts.length + hash(thought.id) * 1.2;
      const distance = 18 + hash(`${thought.id}:r`) * 16;
      stars.set(thought.id, {
        id: thought.id,
        x: center.x + distance * Math.cos(angle),
        y: center.y + distance * Math.sin(angle),
        theme: themeIndex,
      });
    });
  });

  const place = (thought: MindThought) => {
    if (stars.has(thought.id)) return;
    const angle = hash(thought.id) * 2 * Math.PI;
    const distance = hash(`${thought.id}:r`) * Math.min(rx, ry) * 0.45;
    stars.set(thought.id, {
      id: thought.id,
      x: cx + distance * Math.cos(angle),
      y: cy + distance * Math.sin(angle),
      theme: null,
    });
  };
  map.links.forEach((link) => {
    place(link.first);
    place(link.second);
  });
  map.shifts.forEach((shift) => {
    place(shift.before);
    place(shift.after);
  });

  const lines: Constellation['lines'] = [];
  const join = (a: MindThought, b: MindThought, kind: 'link' | 'shift') => {
    const from = stars.get(a.id);
    const to = stars.get(b.id);
    if (from && to) lines.push({ from, to, kind });
  };
  map.links.forEach((link) => join(link.first, link.second, 'link'));
  map.shifts.forEach((shift) => join(shift.before, shift.after, 'shift'));

  return { centers, stars: [...stars.values()], lines };
}

/** Whether there is anything to show beyond the counts. */
export function hasMap(map: MindMap): boolean {
  return Boolean(
    map.themes.length || map.links.length || map.shifts.length || map.quote || map.questions.length
  );
}

/** What the chat opens with to take the next step. */
export function stepPrompt(step: MindPointer): string {
  return `I want to take a first step on this: "${step.thought.title}". The step: ${step.text} Help me do it now, and keep it small.`;
}

/** What the chat opens with to think an open question through. */
export function questionPrompt(question: MindPointer): string {
  return `I keep coming back to this: ${question.text} (I said: "${question.thought.title}".) Help me think it through and land somewhere.`;
}

/** "Read 2 hours ago", from the moment the map was drawn. */
export function readLabel(updatedAt: string | null, now: Date): string | null {
  if (!updatedAt) return null;
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(updatedAt).getTime()) / 60000));
  if (minutes < 1) return 'Read just now';
  if (minutes < 60) return `Read ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Read ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.round(hours / 24);
  return `Read ${days} ${days === 1 ? 'day' : 'days'} ago`;
}

export interface ThoughtAction {
  id: string;
  title: string;
  subtitle: string;
  /** What opens in a new chat, ready for the user to edit and send. */
  prompt: string;
}

/**
 * What can be done with a thought depends on what it is. Feelings get questions that begin
 * with "what": asking why tends to go round in circles.
 */
export function thoughtActions(kind: string, text: string): ThoughtAction[] {
  const quoted = `"${text}"`;
  const clear: ThoughtAction = {
    id: 'clear',
    title: 'Say it clearly',
    subtitle: 'Find what you actually mean',
    prompt: `Help me say this clearly: ${quoted}`,
  };
  const step: ThoughtAction = {
    id: 'step',
    title: 'Find a first step',
    subtitle: 'The smallest test of it',
    prompt: `What's the smallest first step on this? ${quoted}`,
  };
  switch (kind) {
    case 'decision':
      return [
        {
          id: 'why',
          title: 'Why did I decide this?',
          subtitle: 'Write the reason down while you have it',
          prompt: `I decided this: ${quoted}. Help me write down why, so I remember in a year.`,
        },
        {
          id: 'worked',
          title: 'Has it worked out?',
          subtitle: 'Look at it again, honestly',
          prompt: `I decided this a while ago: ${quoted}. Has it worked out? Ask me what you need to know.`,
        },
      ];
    case 'open_loop':
      return [
        {
          id: 'through',
          title: 'Think it through',
          subtitle: 'What you would need to find out',
          prompt: `Help me think this through: ${quoted}`,
        },
        clear,
      ];
    case 'reflection':
      return [
        {
          id: 'name',
          title: 'Name what I feel',
          subtitle: 'Putting it into words helps',
          prompt: `Help me name what I feel about this: ${quoted}`,
        },
        {
          id: 'need',
          title: 'What do I need?',
          subtitle: 'Not advice, just the question',
          prompt: `What do I need here? ${quoted}`,
        },
      ];
    case 'plan':
    case 'intention':
    case 'goal':
    case 'project':
      return [step, clear];
    default:
      return [clear, step];
  }
}

/** Feelings stay as they are: they are not something to tick off or put away. */
export function canBecomeTask(kind: string): boolean {
  return kind !== 'reflection' && kind !== 'decision';
}

export function canLetGo(kind: string): boolean {
  return kind !== 'reflection';
}
