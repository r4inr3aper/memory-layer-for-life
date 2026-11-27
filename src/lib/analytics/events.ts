/**
 * What an analytics event may carry (ADR-066). The rules are here, in code, so a call site
 * cannot quietly send what a person wrote:
 *
 * - An event name is a short snake_case name from this app, never built from content.
 * - Properties are flat: strings up to 80 characters, numbers, booleans. Anything longer is
 *   cut, and nested values are dropped.
 * - Text people typed (messages, memories, searches, titles) is never a property. Send its
 *   length or a bucket of it (`lengthBucket`) instead.
 * - A request path is sent as a template: ids become `:id`.
 */

export type AnalyticsValue = string | number | boolean | null;
export type AnalyticsProps = Record<string, AnalyticsValue>;

export interface AnalyticsEvent {
  /** Generated on the device: sending the same batch twice stores it once. */
  id: string;
  name: string;
  screen: string | null;
  props: AnalyticsProps;
  /** When it happened, on the device clock, ISO 8601. */
  at: string;
  session_id: string;
}

const NAME = /^[a-z][a-z0-9_.]{1,63}$/;
const MAX_PROPS = 24;
const MAX_STRING = 80;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const NUMBER_SEGMENT = /\/\d+(?=\/|$)/g;

export function isEventName(name: string): boolean {
  return NAME.test(name);
}

/** Properties as they may be sent: flat, short, at most 24. */
export function cleanProps(props: Record<string, unknown> | undefined): AnalyticsProps {
  const clean: AnalyticsProps = {};
  if (!props) return clean;
  for (const [key, value] of Object.entries(props)) {
    if (Object.keys(clean).length >= MAX_PROPS) break;
    if (!NAME.test(key)) continue;
    if (value === null || typeof value === 'boolean') {
      clean[key] = value;
    } else if (typeof value === 'number') {
      if (Number.isFinite(value)) clean[key] = Math.round(value * 1000) / 1000;
    } else if (typeof value === 'string') {
      clean[key] = value.length > MAX_STRING ? value.slice(0, MAX_STRING) : value;
    }
  }
  return clean;
}

/** `/threads/4f…/messages` → `/threads/:id/messages`. */
export function pathTemplate(path: string): string {
  const bare = path.split('?')[0];
  return bare.replace(UUID, ':id').replace(NUMBER_SEGMENT, '/:id');
}

/** How long something someone typed was, without what it said. */
export function lengthBucket(text: string): string {
  const length = text.trim().length;
  if (length === 0) return '0';
  if (length <= 20) return '1-20';
  if (length <= 80) return '21-80';
  if (length <= 300) return '81-300';
  if (length <= 1000) return '301-1000';
  return '1000+';
}

/** An id that is unique enough for an event or a session, without a native module. */
export function randomId(): string {
  const hex = (length: number) =>
    Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${((Math.random() * 4) | 8).toString(16)}${hex(3)}-${hex(12)}`;
}

/** The screen a route is: `/memories/4f…` → `memories/[id]`, `/` → `index`. */
export function screenName(pathname: string): string {
  const trimmed = pathTemplate(pathname).replace(/^\/+|\/+$/g, '');
  if (!trimmed) return 'index';
  return trimmed.replace(/:id/g, '[id]').slice(0, MAX_STRING);
}
