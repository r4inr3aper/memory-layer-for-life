/**
 * How a user's Zoop sounds (ADR-081): the choices, what each sounds like, and the codes
 * people pass to each other. A code only fills in the form: nothing is saved until the
 * server has checked it, so a friend's code passes the same checks as typing.
 *
 * Pure functions: nothing here calls the server or a model.
 */

import { isAgentIconKey } from '@/constants/agentIcons';
import type { TileColor } from '@/constants/colors';
import type { Persona, PersonaHumour, PersonaLength, PersonaVibe } from '@/lib/api/types';

export const NOTE_MAX = 300;
export const DEFAULT_PERSONA: Persona = { vibe: 'balanced', length: 'balanced', humour: 'light', note: '' };

export const VIBES: { id: PersonaVibe; label: string; word: string; color: TileColor; lines: [string, string, string] }[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    word: 'Balanced',
    color: 'indigo',
    lines: ['That’s three this week.', 'Want to move it to tomorrow morning?', 'You’re free from 7 to 9.'],
  },
  {
    id: 'dry',
    label: 'Dry',
    word: 'Dry',
    color: 'ink',
    lines: ['Bold strategy.', 'The dumbbells will cope. Tomorrow at 7?', 'I’ve checked, and the morning is suspiciously free.'],
  },
  {
    id: 'warm',
    label: 'Warm',
    word: 'Warm',
    color: 'peach',
    lines: ['That happens, it’s been a long week.', 'Shall we try tomorrow morning?', 'You’re free from 7, and I’ll remind you gently.'],
  },
  {
    id: 'coach',
    label: 'Coach',
    word: 'Direct',
    color: 'marigold',
    lines: ['Third one this week.', 'Go tomorrow at 7, no renegotiating.', 'Pack the bag tonight so the morning has no excuses.'],
  },
  {
    id: 'calm',
    label: 'Calm',
    word: 'Calm',
    color: 'sky',
    lines: ['No harm done.', 'Tomorrow morning is open, whenever you’re ready.', 'Nothing else needs moving.'],
  },
  {
    id: 'hype',
    label: 'Hype',
    word: 'Upbeat',
    color: 'rani',
    lines: ['Reset time!', 'Tomorrow at 7 and we’re back.', 'You were up 5 kg last week, so let’s keep that going.'],
  },
  {
    id: 'curious',
    label: 'Curious',
    word: 'Curious',
    color: 'peacock',
    lines: ['Third skip, all on Thursdays.', 'What’s going on with Thursdays?', 'If it’s the late meeting, mornings might suit you better.'],
  },
];

export const LENGTHS: { value: PersonaLength; label: string; word: string }[] = [
  { value: 'short', label: 'Short', word: 'brief' },
  { value: 'balanced', label: 'Balanced', word: 'to the point' },
  { value: 'full', label: 'Full', word: 'thorough' },
];

export const HUMOURS: { value: PersonaHumour; label: string; word: string }[] = [
  { value: 'none', label: 'None', word: 'straight-faced' },
  { value: 'light', label: 'A little', word: 'a little funny' },
  { value: 'plenty', label: 'Plenty', word: 'very funny' },
];

export function vibeOf(id: PersonaVibe) {
  return VIBES.find((vibe) => vibe.id === id) ?? VIBES[0];
}

/** What it would say about a skipped workout, so a choice can be heard before it is saved. */
export function sampleReply(persona: Persona): string {
  const [first, second, third] = vibeOf(persona.vibe).lines;
  const parts = persona.length === 'short' ? [first] : persona.length === 'full' ? [first, second, third] : [first, second];
  if (persona.humour === 'plenty') parts.push('The couch sends its regards.');
  return parts.join(' ');
}

/** "Dry, brief, and very funny." */
export function describePersona(persona: Persona): string {
  const length = LENGTHS.find((item) => item.value === persona.length)?.word ?? 'to the point';
  const humour = HUMOURS.find((item) => item.value === persona.humour)?.word ?? 'a little funny';
  return `${vibeOf(persona.vibe).word}, ${length}, and ${humour}.`;
}

export interface SharedZoop {
  name: string | null;
  icon: string | null;
  persona: Persona;
}

const PREFIX = 'zoop1.';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function toBytes(text: string): number[] {
  const escaped = encodeURIComponent(text);
  const bytes: number[] = [];
  for (let index = 0; index < escaped.length; index += 1) {
    if (escaped[index] === '%') {
      bytes.push(parseInt(escaped.slice(index + 1, index + 3), 16));
      index += 2;
    } else {
      bytes.push(escaped.charCodeAt(index));
    }
  }
  return bytes;
}

function fromBytes(bytes: number[]): string {
  return decodeURIComponent(bytes.map((byte) => `%${byte.toString(16).padStart(2, '0')}`).join(''));
}

function encode(bytes: number[]): string {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const [a, b, c] = [bytes[index], bytes[index + 1], bytes[index + 2]];
    out += ALPHABET[a >> 2];
    out += ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) out += ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)];
    if (c !== undefined) out += ALPHABET[c & 63];
  }
  return out;
}

function decode(text: string): number[] | null {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value === -1) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 255);
    }
  }
  return bytes;
}

export function shareCode(zoop: SharedZoop): string {
  const { vibe, length, humour, note } = zoop.persona;
  return PREFIX + encode(toBytes(JSON.stringify({ n: zoop.name, i: zoop.icon, v: vibe, l: length, h: humour, t: note })));
}

const MAX_NAME = 40;

/** A code found anywhere in what was pasted, or null when there is none worth trusting. */
export function readShareCode(pasted: string): SharedZoop | null {
  const found = pasted.match(/zoop1\.([A-Za-z0-9_-]+)/);
  if (!found) return null;
  const bytes = decode(found[1]);
  if (!bytes) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(fromBytes(bytes)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const vibe = VIBES.find((item) => item.id === data.v)?.id;
  const length = LENGTHS.find((item) => item.value === data.l)?.value;
  const humour = HUMOURS.find((item) => item.value === data.h)?.value;
  if (!vibe || !length || !humour) return null;
  return {
    name: typeof data.n === 'string' && data.n.trim() ? data.n.trim().slice(0, MAX_NAME) : null,
    icon: isAgentIconKey(data.i) ? data.i : null,
    persona: { vibe, length, humour, note: typeof data.t === 'string' ? data.t.slice(0, NOTE_MAX) : '' },
  };
}
