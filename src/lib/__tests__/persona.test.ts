import {
  DEFAULT_PERSONA,
  describePersona,
  readShareCode,
  sampleReply,
  shareCode,
} from '../persona';

describe('how a Zoop sounds', () => {
  it('lets a choice be heard before it is saved', () => {
    expect(sampleReply({ ...DEFAULT_PERSONA, vibe: 'dry', length: 'short', humour: 'none' })).toBe('Bold strategy.');
    expect(sampleReply({ ...DEFAULT_PERSONA, vibe: 'dry', length: 'short', humour: 'plenty' })).toContain('couch');
  });

  it('says what it is in a line', () => {
    expect(describePersona({ ...DEFAULT_PERSONA, vibe: 'dry', length: 'short', humour: 'plenty' })).toBe(
      'Dry, brief, and very funny.'
    );
  });
});

describe('share codes', () => {
  const zoop = {
    name: 'Bhai',
    icon: 'rocket',
    persona: { vibe: 'coach', length: 'short', humour: 'plenty', note: 'Hinglish chalega, “no pep talk” 🙏' },
  } as const;

  it('carries a Zoop there and back, in any script', () => {
    expect(readShareCode(shareCode({ ...zoop, persona: { ...zoop.persona } }))).toEqual(zoop);
  });

  it('finds the code inside whatever was pasted', () => {
    const code = shareCode({ ...zoop, persona: { ...zoop.persona } });
    expect(readShareCode(`Make your Zoop sound like mine: ${code} thanks`)?.name).toBe('Bhai');
  });

  it('refuses what is not a code', () => {
    expect(readShareCode('hello')).toBeNull();
    expect(readShareCode('zoop1.!!!!')).toBeNull();
    expect(readShareCode('zoop1.aGVsbG8')).toBeNull();
  });

  it('refuses a code with options that do not exist, and drops an unknown face', () => {
    const encoded = (data: object) => shareCode({ name: null, icon: null, persona: DEFAULT_PERSONA }).slice(0, 6) + btoaUrl(JSON.stringify(data));
    expect(readShareCode(encoded({ v: 'evil', l: 'short', h: 'none', t: '' }))).toBeNull();
    expect(readShareCode(encoded({ i: 'nonsense', v: 'dry', l: 'short', h: 'none', t: '' }))?.icon).toBeNull();
  });

  it('keeps a long note to the limit, so the form never holds more than can be saved', () => {
    const long = shareCode({ name: 'A', icon: null, persona: { ...DEFAULT_PERSONA, note: 'x'.repeat(900) } });
    expect(readShareCode(long)?.persona.note).toHaveLength(300);
  });
});

function btoaUrl(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}
