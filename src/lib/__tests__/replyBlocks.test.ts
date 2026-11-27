import { clipCode, normalizeMarkdown, replyPlainText, splitReply } from '@/lib/replyBlocks';

describe('splitReply', () => {
  it('leaves a reply without drafts as one block', () => {
    expect(splitReply('Hello\n\n- one\n- two')).toEqual([
      { kind: 'text', text: 'Hello\n\n- one\n- two' },
    ]);
  });

  it('turns each quote into a draft, with the bold line above as its label', () => {
    const reply = [
      "They want a yes by Friday.",
      '',
      '**Warm no**',
      '> Thanks for asking, but I can not this time.',
      '',
      '**Buy time**',
      '> Let me check and get back to you tomorrow.',
      '',
      'I would send the second.',
    ].join('\n');

    expect(splitReply(reply)).toEqual([
      { kind: 'text', text: 'They want a yes by Friday.' },
      { kind: 'draft', label: 'Warm no', text: 'Thanks for asking, but I can not this time.' },
      { kind: 'draft', label: 'Buy time', text: 'Let me check and get back to you tomorrow.' },
      { kind: 'text', text: 'I would send the second.' },
    ]);
  });

  it('reads the ways a label can be written', () => {
    for (const line of ['**Warm no:**', '1. **Warm no**', '- **Warm no**', '__Warm no__']) {
      expect(splitReply(`${line}\n> Hi`)).toEqual([{ kind: 'draft', label: 'Warm no', text: 'Hi' }]);
    }
  });

  it('allows a blank line between the label and the quote', () => {
    expect(splitReply('**Warm no**\n\n> Hi')).toEqual([
      { kind: 'draft', label: 'Warm no', text: 'Hi' },
    ]);
  });

  it('keeps a bold sentence that is too long to be a label', () => {
    const long = `**${'word '.repeat(12).trim()}**`;
    expect(splitReply(`${long}\n> Hi`)).toEqual([
      { kind: 'text', text: long },
      { kind: 'draft', text: 'Hi' },
    ]);
  });

  it('does not take a label from text that continues after the bold part', () => {
    expect(splitReply('**Note:** say this\n> Hi')).toEqual([
      { kind: 'text', text: '**Note:** say this' },
      { kind: 'draft', text: 'Hi' },
    ]);
  });

  it('keeps every line of a long draft and its blank lines', () => {
    expect(splitReply('> Hi team,\n>\n> Please refund me.\n> Asha')).toEqual([
      { kind: 'draft', text: 'Hi team,\n\nPlease refund me.\nAsha' },
    ]);
  });

  it('drops bold marks from a draft, which would be pasted as asterisks', () => {
    expect(splitReply('> Please **refund** me')).toEqual([
      { kind: 'draft', text: 'Please refund me' },
    ]);
  });

  it('copes with a draft still streaming in', () => {
    expect(splitReply('**Warm no**\n> Thanks for')).toEqual([
      { kind: 'draft', label: 'Warm no', text: 'Thanks for' },
    ]);
    expect(splitReply('**Warm no**\n>')).toEqual([]);
  });

  it('leaves a quote mark inside a code block alone', () => {
    expect(splitReply('```bash\n> not a draft\n```')).toEqual([
      { kind: 'code', language: 'bash', text: '> not a draft' },
    ]);
  });

  it('is empty for an empty reply', () => {
    expect(splitReply('')).toEqual([]);
  });
});

describe('replyPlainText', () => {
  it('leaves out the quote marks and keeps the labels', () => {
    expect(replyPlainText('Try this:\n\n**Warm no**\n> Hi')).toBe('Try this:\n\nWarm no\nHi');
  });

  it('leaves ordinary text as it is', () => {
    expect(replyPlainText('Just **text**')).toBe('Just **text**');
  });
});

describe('splitReply, every shape a draft arrives in', () => {
  it('reads a quote indented under a numbered label', () => {
    expect(splitReply('1. **Warm no**\n    > Hi')).toEqual([
      { kind: 'draft', label: 'Warm no', text: 'Hi' },
    ]);
  });

  it('treats a prose code block as a draft, which models do with emails', () => {
    expect(splitReply('**Email**\n```\nHi team,\n\nPlease refund me.\n```')).toEqual([
      { kind: 'draft', label: 'Email', text: 'Hi team,\n\nPlease refund me.' },
    ]);
  });

  it('reads a quote written as a list item', () => {
    expect(splitReply('**Warm no**\n- > Hi')).toEqual([
      { kind: 'draft', label: 'Warm no', text: 'Hi' },
    ]);
  });

  it('keeps real code as code, with its language', () => {
    expect(splitReply('```python\nprint("hi")\n```')).toEqual([
      { kind: 'code', language: 'python', text: 'print("hi")' },
    ]);
    expect(splitReply('```\nconst a = 1;\n```')).toEqual([{ kind: 'code', text: 'const a = 1;' }]);
  });

  it('copes with a code block still streaming in', () => {
    expect(splitReply('```js\nconst a')).toEqual([
      { kind: 'code', language: 'js', text: 'const a' },
    ]);
  });

  it('keeps text before, between, and after in order', () => {
    expect(splitReply('One\n\n> Two\n\nThree\n\n```py\nx = 1\n```\n\nFour').map((b) => b.kind)).toEqual(
      ['text', 'draft', 'text', 'code', 'text'],
    );
  });
});

describe('splitReply, code in every shape', () => {
  it('ignores anything after the language', () => {
    expect(splitReply('```python title="app.py" linenos\nprint(1)\n```')).toEqual([
      { kind: 'code', language: 'python', text: 'print(1)' },
    ]);
  });

  it('keeps a shorter fence inside a longer one', () => {
    expect(splitReply('````js\n```\nconst a = 1;\n```\n````')).toEqual([
      { kind: 'code', language: 'js', text: '```\nconst a = 1;\n```' },
    ]);
  });

  it('does not close on a different fence', () => {
    expect(splitReply('~~~js\n```\nconst a = 1;\n~~~')).toEqual([
      { kind: 'code', language: 'js', text: '```\nconst a = 1;' },
    ]);
  });

  it('brings code in a list item back to the margin and keeps its own indent', () => {
    expect(splitReply('1. Install:\n\n   ```js\n   if (a) {\n     b();\n   }\n   ```\n\n2. Run')).toEqual([
      { kind: 'text', text: '1. Install:' },
      { kind: 'code', language: 'js', text: 'if (a) {\n  b();\n}' },
      { kind: 'text', text: '2. Run' },
    ]);
  });

  it('keeps a reply going when the block is never closed', () => {
    expect(splitReply('Here:\n\n```js\nconst a = 1;').map((block) => block.kind)).toEqual([
      'text',
      'code',
    ]);
  });
});

describe('clipCode', () => {
  const many = Array.from({ length: 100 }, (_, index) => `line ${index}`).join('\n');

  it('leaves a short block whole', () => {
    expect(clipCode('a\nb', 12, 800)).toEqual({ text: 'a\nb', isClipped: false, lineCount: 2 });
  });

  it('folds a long block by lines and counts all of them', () => {
    const clipped = clipCode(many, 12, 800);
    expect(clipped.text.split('\n')).toHaveLength(12);
    expect(clipped.isClipped).toBe(true);
    expect(clipped.lineCount).toBe(100);
  });

  it('folds one enormous line by its length', () => {
    const clipped = clipCode('x'.repeat(5000), 12, 800);
    expect(clipped.text).toHaveLength(800);
    expect(clipped.isClipped).toBe(true);
    expect(clipped.lineCount).toBe(1);
  });
});

describe('normalizeMarkdown', () => {
  it('leaves an ordinary reply alone', () => {
    const reply = 'Hello there.\n\n- One\n- Two';
    expect(normalizeMarkdown(reply)).toBe(reply);
  });

  it('keeps a single line break as a line break', () => {
    expect(normalizeMarkdown('Name: Asha\nDate: 3 Jan')).toBe('Name: Asha  \nDate: 3 Jan');
  });

  it('does not force breaks before lists or inside them', () => {
    expect(normalizeMarkdown('Do this:\n- One\n- Two')).toBe('Do this:\n- One\n- Two');
  });

  it('makes a lone bold line a section label', () => {
    expect(normalizeMarkdown('**Do this now:**\n- One')).toBe('### Do this now\n\n- One');
  });

  it('leaves bold that starts a sentence alone', () => {
    expect(normalizeMarkdown('**Verdict:** Scam')).toBe('**Verdict:** Scam');
  });

  it('brings every heading level to one section label', () => {
    expect(normalizeMarkdown('# Big\n\n###### Small')).toBe('### Big\n\n### Small');
  });

  it('stacks a two-column table into lines', () => {
    expect(normalizeMarkdown('| Item | Cost |\n|---|---|\n| Rent | 20k |\n| Food | 8k |')).toBe(
      '- **Rent:** 20k\n- **Food:** 8k',
    );
  });

  it('stacks a wider table into small lists', () => {
    const table = 'Plan | Price | Data\n--- | --- | ---\nBasic | 299 | 2 GB';
    expect(normalizeMarkdown(table)).toBe('**Basic**\n\n- Price: 299\n- Data: 2 GB');
  });

  it('leaves a pipe in a sentence alone', () => {
    expect(normalizeMarkdown('Use a | b here.')).toBe('Use a | b here.');
  });

  it('turns a picture into a link', () => {
    expect(normalizeMarkdown('![Map](https://a.co/m.png)')).toBe('[Map](https://a.co/m.png)');
  });

  it('draws task lists with boxes', () => {
    expect(normalizeMarkdown('- [ ] Pay rent\n- [x] Call mom')).toBe('☐ Pay rent  \n☑ Call mom');
  });

  it('closes up a list written with blank lines between its items', () => {
    expect(normalizeMarkdown('- One\n\n- Two\n\n\n- Three')).toBe('- One\n- Two\n- Three');
    expect(normalizeMarkdown('1. One\n\n2. Two')).toBe('1. One\n2. Two');
  });

  it('keeps the blank line after a list', () => {
    expect(normalizeMarkdown('- One\n\nAfter the list')).toBe('- One\n\nAfter the list');
  });

  it('turns an html break into a line break', () => {
    expect(normalizeMarkdown('One<br>Two')).toBe('One  \nTwo');
  });

  it('leaves code untouched', () => {
    const code = '```\n# not a heading\n| a | b |\n```';
    expect(normalizeMarkdown(code)).toBe(code);
  });

  describe('while streaming', () => {
    it('closes bold that is still open', () => {
      expect(normalizeMarkdown('This is **very impor', true)).toBe('This is **very impor**');
    });

    it('hides marks that have only just started', () => {
      expect(normalizeMarkdown('This is **', true)).toBe('This is');
      expect(normalizeMarkdown('This is *', true)).toBe('This is');
    });

    it('hides half a link', () => {
      expect(normalizeMarkdown('See [the site](https://exa', true)).toBe('See the site');
      expect(normalizeMarkdown('See [the si', true)).toBe('See the si');
    });

    it('closes open code', () => {
      expect(normalizeMarkdown('Run `npm i', true)).toBe('Run `npm i`');
    });

    it('does not take the line being written for a section label', () => {
      expect(normalizeMarkdown('**Do this now**', true)).toBe('**Do this now**');
    });

    it('leaves a finished reply exactly as it would be', () => {
      expect(normalizeMarkdown('All **done** here.', true)).toBe('All **done** here.');
    });
  });
});
