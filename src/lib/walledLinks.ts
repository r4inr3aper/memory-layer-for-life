/**
 * Links Cooper cannot open
 *
 * Posts on LinkedIn, Instagram, Facebook, X, and the like are shown only to signed-in
 * people, so a link to one tells Cooper nothing (the backend's `read_url` says so). Catching
 * such a link while the user is still typing lets the chat offer the two things that do
 * work, pasting the post's text or attaching a screenshot of it, before a round trip is
 * spent finding out.
 */

/** Hosts whose posts need a sign-in, with the name to show for each. */
const WALLED_SITES: readonly { host: string; name: string }[] = [
  { host: 'linkedin.com', name: 'LinkedIn' },
  { host: 'lnkd.in', name: 'LinkedIn' },
  { host: 'instagram.com', name: 'Instagram' },
  { host: 'facebook.com', name: 'Facebook' },
  { host: 'fb.com', name: 'Facebook' },
  { host: 'fb.watch', name: 'Facebook' },
  { host: 'x.com', name: 'X' },
  { host: 'twitter.com', name: 'X' },
  { host: 'threads.net', name: 'Threads' },
  { host: 'tiktok.com', name: 'TikTok' },
];

export interface WalledLink {
  url: string;
  /** The site's name for the user, e.g. "LinkedIn". */
  site: string;
}

// A word that looks like an address: optional scheme, a dotted host, an optional path.
const ADDRESS = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(?:[/?#]\S*)?$/i;

/** The first link in `text` that points at a sign-in-only site, or null. */
export function findWalledLink(text: string): WalledLink | null {
  for (const word of text.split(/\s+/)) {
    const cleaned = word.replace(/^[(<"']+|[)>"'.,;!?]+$/g, '');
    const host = ADDRESS.exec(cleaned)?.[1]?.toLowerCase();
    if (!host) continue;
    const site = WALLED_SITES.find((entry) => host === entry.host || host.endsWith(`.${entry.host}`));
    if (site) return { url: cleaned, site: site.name };
  }
  return null;
}

/** How much of `text` is the user's own words rather than addresses. */
export function textLengthWithoutLinks(text: string): number {
  return text
    .split(/\s+/)
    .filter((word) => word && !ADDRESS.test(word.replace(/^[(<"']+|[)>"'.,;!?]+$/g, '')))
    .join(' ').length;
}

/** Enough text beside the link that the post has probably been pasted already. */
export const PASTED_POST_MIN_CHARS = 200;
