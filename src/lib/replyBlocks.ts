/**
 * How an assistant reply becomes what the chat draws, whatever shape it comes in.
 *
 * `splitReply` separates what Zoop says from what the user is meant to use. Drafts are
 * Markdown blockquotes, with an optional bold label above them (assistant prompt 1.16), and
 * each becomes a card with a Copy button, so three suggested replies read as three things.
 * Code gets a card of its own too. A code block holding plain prose is a draft in disguise,
 * which models often do with emails.
 *
 * `normalizeMarkdown` fixes what a phone-sized bubble cannot show well, or what a model did
 * not mean: tables become stacked lines, a lone bold line becomes a section label, a single
 * line break stays a line break, and half-streamed formatting never shows its asterisks.
 */

export type ReplyBlock =
  | { kind: 'text'; text: string }
  | { kind: 'draft'; text: string; label?: string }
  | { kind: 'code'; text: string; language?: string };

const QUOTE_LINE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?>\s?(.*)$/;
// An opening fence and its language; anything after the language is ignored.
const FENCE_OPEN = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/;
// A line that is only bold text, such as `**Warm no**`, `**Warm no:**`, or `1. **Warm no**`.
const LABEL_LINE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*|__)([^*_].*?)(?:\*\*|__)\s*:?\s*$/;
const MAX_LABEL_CHARS = 40;
// Marks of source code. Prose has none of these at the end of a line or as assignments.
const CODE_SIGNS = /[{};]\s*$|=>|==|\b(def|function|const|let|var|import|class|return|SELECT)\b|^\s{2,}\S/m;
const PROSE_LANGUAGES = new Set(['', 'text', 'txt', 'plain', 'plaintext', 'markdown', 'md']);

function plain(text: string): string {
  return text.replace(/\*\*|__/g, '').trim();
}

function isProse(code: string, language: string): boolean {
  return PROSE_LANGUAGES.has(language.toLowerCase()) && !CODE_SIGNS.test(code);
}

/** The label on the last line of `lines`, taken off them. */
function takeLabel(lines: string[]): string | undefined {
  while (lines.length > 0 && !lines[lines.length - 1].trim()) {
    lines.pop();
  }
  const match = lines.length > 0 ? LABEL_LINE.exec(lines[lines.length - 1]) : null;
  if (!match) {
    return undefined;
  }
  const label = match[1].replace(/:$/, '').trim();
  if (label.length > MAX_LABEL_CHARS) {
    return undefined;
  }
  lines.pop();
  return label;
}

export function splitReply(text: string): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  let prose: string[] = [];
  let quote: string[] | null = null;
  let label: string | undefined;
  let code: string[] | null = null;
  let language = '';
  let fence = '';
  let fenceIndent = 0;

  const addDraft = (body: string) => {
    if (body) {
      blocks.push(label ? { kind: 'draft', text: body, label } : { kind: 'draft', text: body });
    }
    label = undefined;
  };
  const flushProse = () => {
    const body = prose.join('\n').trim();
    if (body) {
      blocks.push({ kind: 'text', text: body });
    }
    prose = [];
  };
  const flushQuote = () => {
    if (quote !== null) {
      addDraft(plain(quote.join('\n')));
      quote = null;
    }
  };
  const flushCode = () => {
    if (code === null) {
      return;
    }
    const body = code.join('\n').replace(/\s+$/, '');
    if (isProse(body, language)) {
      addDraft(plain(body));
    } else if (body) {
      blocks.push(language ? { kind: 'code', text: body, language } : { kind: 'code', text: body });
    }
    code = null;
    label = undefined;
  };

  const closesFence = (line: string) => {
    const trimmed = line.trim();
    return (
      trimmed.length >= fence.length &&
      trimmed === fence[0].repeat(trimmed.length)
    );
  };

  for (const line of text.split('\n')) {
    if (code !== null) {
      if (closesFence(line)) {
        flushCode();
      } else {
        // Code inside a list item is indented with it; the card shows it from the margin.
        code.push(line.slice(Math.min(fenceIndent, line.length - line.trimStart().length)));
      }
      continue;
    }
    const opening = FENCE_OPEN.exec(line);
    if (opening) {
      flushQuote();
      label = takeLabel(prose);
      flushProse();
      code = [];
      fenceIndent = opening[1].length;
      fence = opening[2];
      language = opening[3];
      continue;
    }
    const match = QUOTE_LINE.exec(line);
    if (match) {
      if (quote === null) {
        label = takeLabel(prose);
        flushProse();
        quote = [];
      }
      quote.push(match[1]);
    } else {
      flushQuote();
      prose.push(line);
    }
  }
  flushQuote();
  flushCode();
  flushProse();
  return blocks;
}

export interface ClippedCode {
  text: string;
  isClipped: boolean;
  /** Lines in the whole block. */
  lineCount: number;
}

/** How much of a block fits a chat: by lines, and by length for one enormous line. */
export function clipCode(text: string, maxLines: number, maxChars: number): ClippedCode {
  const lines = text.split('\n');
  let clipped = lines.slice(0, maxLines).join('\n');
  if (clipped.length > maxChars) {
    clipped = clipped.slice(0, maxChars);
  }
  return { text: clipped, isClipped: clipped.length < text.length, lineCount: lines.length };
}

/** A reply as plain text for Copy and Share, without the quote marks. */
export function replyPlainText(text: string): string {
  return splitReply(text)
    .map((block) => {
      if (block.kind === 'draft' && block.label) {
        return `${block.label}\n${block.text}`;
      }
      return block.text;
    })
    .join('\n\n');
}

// --- Markdown a bubble can show ---------------------------------------------------------

const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
// A line that starts its own block, so the line before it needs no forced break.
const BLOCK_START = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>|\||```|~~~|-{3,}\s*$|\*{3,}\s*$|_{3,}\s*$)/;
const TASK_ITEM = /^\s*[-*+]\s+\[[ xX]\]\s/;
const LIST_ITEM = /^\s*(?:[-*+]\s|\d+[.)]\s)/;
const LONE_BOLD = /^\s*(?:\*\*|__)([^*_].*?)(?:\*\*|__)\s*:?\s*$/;
const MAX_SECTION_LABEL_CHARS = 60;

function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** A table is unreadable at phone width: two columns become lines, more become small lists. */
function stackedTable(header: string[], rows: string[][]): string[] {
  const out: string[] = [];
  for (const row of rows) {
    if (header.length <= 2) {
      out.push(`- **${row[0] ?? ''}:** ${row[1] ?? ''}`);
    } else {
      out.push('', `**${row[0] ?? ''}**`, '');
      row.slice(1).forEach((cell, index) => {
        out.push(`- ${header[index + 1] ?? ''}: ${cell}`);
      });
    }
  }
  out.push('');
  return out;
}

/** Closes what is still open at the end of a reply that is being written. */
function closeOpenMarks(text: string): string {
  let closed = text
    // Half a link or half of a closing mark at the very end.
    .replace(/\[([^\]\n]*)\]\([^)\n]*$/, '$1')
    .replace(/\[([^\]\n]*)$/, '$1')
    .replace(/(^|[^*])\*$/, '$1');
  const bolds = closed.match(/\*\*/g)?.length ?? 0;
  if (bolds % 2 === 1) {
    closed = closed.replace(/\s+$/, '');
    closed = closed.endsWith('**') ? closed.slice(0, -2) : `${closed}**`;
  }
  const ticks = closed.match(/`/g)?.length ?? 0;
  if (ticks % 2 === 1) {
    closed = `${closed}\``;
  }
  return closed;
}

export function normalizeMarkdown(text: string, isStreaming = false): string {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .split('\n');
  const out: string[] = [];
  let isInCode = false;

  for (let index = 0; index < lines.length; index += 1) {
    let line = lines[index];

    if (/^\s*(```|~~~)/.test(line)) {
      isInCode = !isInCode;
      out.push(line);
      continue;
    }
    if (isInCode) {
      out.push(line);
      continue;
    }

    const next = lines[index + 1];
    if (line.includes('|') && next !== undefined && TABLE_RULE.test(next) && next.includes('-')) {
      const header = tableCells(line);
      const rows: string[][] = [];
      let cursor = index + 2;
      while (cursor < lines.length && lines[cursor].includes('|')) {
        rows.push(tableCells(lines[cursor]));
        cursor += 1;
      }
      out.push(...stackedTable(header, rows));
      index = cursor - 1;
      continue;
    }

    line = line
      // A picture in a chat bubble is a link: it loads nothing unasked and cannot overflow.
      .replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, alt: string, url: string) =>
        `[${alt || url}](${url})`,
      )
      // The box is the marker: as a list item, it would have a bullet as well.
      .replace(/^\s*[-*+]\s+\[ \]\s+/, '☐ ')
      .replace(/^\s*[-*+]\s+\[[xX]\]\s+/, '☑ ')
      .replace(/^#{1,6}\s+/, '### ');

    const lone = LONE_BOLD.exec(line);
    const isLastLine = index === lines.length - 1;
    if (
      lone &&
      lone[1].length <= MAX_SECTION_LABEL_CHARS &&
      !(isStreaming && isLastLine) &&
      !(next !== undefined && QUOTE_LINE.test(next))
    ) {
      out.push('', `### ${lone[1].replace(/:$/, '').trim()}`, '');
      continue;
    }

    // A blank line between list items would space them apart from the ones in other lists.
    if (line.trim() === '' && out.length > 0 && LIST_ITEM.test(out[out.length - 1])) {
      let ahead = index + 1;
      while (ahead < lines.length && lines[ahead].trim() === '') {
        ahead += 1;
      }
      if (ahead < lines.length && LIST_ITEM.test(lines[ahead])) {
        continue;
      }
    }

    // Markdown would join these lines; a model writing two lines means two lines.
    const continues =
      next !== undefined &&
      line.trim() !== '' &&
      next.trim() !== '' &&
      (!BLOCK_START.test(next) || TASK_ITEM.test(next)) &&
      !/^\s*#{1,6}\s/.test(line);
    out.push(continues ? `${line.replace(/\s+$/, '')}  ` : line);
  }

  const joined = out.join('\n');
  return (isStreaming ? closeOpenMarks(joined.replace(/\s+$/, '')) : joined).trim();
}
