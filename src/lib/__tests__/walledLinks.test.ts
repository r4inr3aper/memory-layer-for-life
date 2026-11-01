import { findWalledLink, textLengthWithoutLinks } from '../walledLinks';

describe('findWalledLink', () => {
  it.each([
    ['https://lnkd.in/p/gSZMYGnX', 'LinkedIn'],
    ['apply to https://www.linkedin.com/posts/asha_hiring-activity-123-abcd now', 'LinkedIn'],
    ['lnkd.in/p/abc', 'LinkedIn'],
    ['(https://www.instagram.com/p/xyz/)', 'Instagram'],
    ['see https://m.facebook.com/story.php?id=1.', 'Facebook'],
    ['https://x.com/someone/status/1', 'X'],
    ['https://fb.watch/abc', 'Facebook'],
  ])('finds a link to %s', (text, site) => {
    expect(findWalledLink(text)?.site).toBe(site);
  });

  it('gives the link without surrounding punctuation', () => {
    expect(findWalledLink('Apply here: (https://lnkd.in/p/abc).')?.url).toBe('https://lnkd.in/p/abc');
  });

  it.each([
    'https://blog.example.com/postgres',
    'https://notlinkedin.com/post',
    'https://linkedin.com.evil.example/post',
    'my linkedin is great',
    'e.g. fix it.',
    '',
  ])('ignores %s', (text) => {
    expect(findWalledLink(text)).toBeNull();
  });
});

describe('textLengthWithoutLinks', () => {
  it('counts only the words that are not addresses', () => {
    expect(textLengthWithoutLinks('apply https://lnkd.in/p/abc please')).toBe('apply please'.length);
    expect(textLengthWithoutLinks('https://lnkd.in/p/abc')).toBe(0);
  });
});
