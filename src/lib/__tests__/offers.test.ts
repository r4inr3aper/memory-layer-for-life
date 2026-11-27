import type { OfferNote } from '@/lib/api/types';
import { offerSource, offerStock } from '@/lib/offers';

const offer: OfferNote = {
  product: 'Sony WH-1000XM5',
  price: '₹24,990',
  seller: 'amazon.in',
  url: 'https://amazon.in/dp/B09',
  availability: 'in_stock',
  source: 'page',
  checked_at: '2026-11-06T14:05:00',
};
const sameDay = new Date('2026-11-06T18:00:00');

describe('offerStock', () => {
  it('only claims stock the page showed', () => {
    expect(offerStock(offer).label).toBe('In stock');
    expect(offerStock({ ...offer, availability: 'out_of_stock' }).tone).toBe('bad');
    expect(offerStock({ ...offer, availability: 'unknown' }).label).toBe('Stock not confirmed');
  });
});

describe('offerSource', () => {
  it('names the shop and the time it was checked', () => {
    expect(offerSource(offer, sameDay)).toMatch(/^Checked on amazon\.in, 2:05/);
  });

  it('shows the date on a price from another day, so it reads as old', () => {
    const later = offerSource(offer, new Date('2026-11-09T09:00:00'));
    expect(later).toMatch(/Nov/);
    expect(offerSource(offer, sameDay)).not.toMatch(/Nov/);
  });

  it('marks a search snippet as weaker than the page', () => {
    expect(offerSource({ ...offer, source: 'search' }, sameDay)).toMatch(/Confirm on amazon\.in/);
  });

  it('says a screenshot is the user’s own', () => {
    expect(offerSource({ ...offer, source: 'screenshot' }, sameDay)).toBe('From your screenshot');
  });
});
