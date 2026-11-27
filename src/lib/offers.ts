/**
 * What a product card says about where its details came from. Only the backend's check
 * can create an offer, so these words are about honesty, not decoration: a price is a
 * snapshot, and a search snippet or a screenshot is weaker than the shop's own page.
 */

import type { OfferNote } from '@/lib/api/types';

export function offerStock(offer: OfferNote): { label: string; tone: 'good' | 'bad' | 'plain' } {
  if (offer.availability === 'in_stock') return { label: 'In stock', tone: 'good' };
  if (offer.availability === 'out_of_stock') return { label: 'Out of stock', tone: 'bad' };
  return { label: 'Stock not confirmed', tone: 'plain' };
}

function checkedTime(iso: string, now: Date): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}

export function offerSource(offer: OfferNote, now: Date = new Date()): string {
  const when = checkedTime(offer.checked_at, now);
  if (offer.source === 'screenshot') return 'From your screenshot';
  if (offer.source === 'search') {
    return `Seen in search results, ${when}. Confirm on ${offer.seller || 'the site'}.`;
  }
  return `Checked on ${offer.seller || 'the site'}, ${when}`;
}
