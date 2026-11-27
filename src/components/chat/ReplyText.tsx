/**
 * ReplyText: an assistant reply. Zoop's own words are Markdown, cleaned up for a phone;
 * anything written for the user to send sits in its own white card on the gray bubble, with
 * a label and a Copy button; code sits in a card that wraps its lines and folds when long.
 */

import { MarkdownText } from '@/components/chat/MarkdownText';
import { AppText, PressableScale } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Fonts, Radius, continuous } from '@/constants/theme';
import { showToast } from '@/context/ToastContext';
import { copyText } from '@/lib/clipboard';
import { haptic } from '@/lib/haptics';
import { clipCode, normalizeMarkdown, splitReply } from '@/lib/replyBlocks';
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Copy01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react-native';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

const COPIED_MS = 1800;
// A long block starts folded to this: a screenful of code at most.
const FOLDED_CODE_LINES = 12;
const FOLDED_CODE_CHARS = 420;
// Unfolded, the most a single text view is asked to draw; Copy still takes everything.
const MAX_CODE_LINES = 600;
const MAX_CODE_CHARS = 30_000;

export interface ReplyTextProps {
  text: string;
  /** Still being written: half-finished formatting is closed so it never shows raw. */
  streaming?: boolean;
}

function ReplyTextBase({ text, streaming = false }: ReplyTextProps) {
  const styles = useStyles();
  const blocks = useMemo(() => splitReply(text), [text]);
  return (
    <View style={styles.blocks}>
      {blocks.map((block, index) => {
        if (block.kind === 'text') {
          // Only the last block can be cut off mid-word.
          const isOpen = streaming && index === blocks.length - 1;
          return <MarkdownText key={index} text={normalizeMarkdown(block.text, isOpen)} />;
        }
        if (block.kind === 'code') {
          return <CodeCard key={index} language={block.language} text={block.text} />;
        }
        return <DraftCard key={index} label={block.label} text={block.text} />;
      })}
    </View>
  );
}

export const ReplyText = memo(ReplyTextBase);

function CopyButton({ text, label }: { text: string; label: string }) {
  const styles = useStyles();
  const Colors = usePalette();
  const [isCopied, setIsCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const copy = async () => {
    if (!(await copyText(text))) {
      haptic.error();
      showToast('Could not copy this. Touch and hold the message instead.');
      return;
    }
    haptic.light();
    setIsCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setIsCopied(false), COPIED_MS);
  };

  const tone = isCopied ? Colors.systemGreen : Colors.tint;
  return (
    <PressableScale
      onPress={() => void copy()}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      containerStyle={styles.copyTouch}
      style={styles.copy}>
      <HugeiconsIcon icon={isCopied ? Tick02Icon : Copy01Icon} size={15} color={tone} strokeWidth={2} />
      <AppText variant="footnote" weight="600" color={tone}>
        {isCopied ? 'Copied' : 'Copy'}
      </AppText>
    </PressableScale>
  );
}

function DraftCard({ label, text }: { label?: string; text: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.card, continuous]}>
      {label ? (
        <AppText variant="footnote" weight="600" color="secondary" style={styles.label}>
          {label}
        </AppText>
      ) : null}
      <AppText variant="body">{text}</AppText>
      <CopyButton text={text} label={label ? `Copy ${label}` : 'Copy this message'} />
    </View>
  );
}

/**
 * Code wraps rather than scrolling sideways: a sideways scroller inside the chat fights the
 * swipe that opens the chat list, and a line off the edge may as well not be there. A long
 * block starts folded so it cannot bury the conversation, and Copy always takes all of it.
 */
function CodeCard({ language, text }: { language?: string; text: string }) {
  const styles = useStyles();
  const Colors = usePalette();
  const [isOpen, setIsOpen] = useState(false);
  const shown = isOpen
    ? clipCode(text, MAX_CODE_LINES, MAX_CODE_CHARS)
    : clipCode(text, FOLDED_CODE_LINES, FOLDED_CODE_CHARS);
  const canFold = clipCode(text, FOLDED_CODE_LINES, FOLDED_CODE_CHARS).isClipped;
  const showAll = shown.lineCount > 1 ? `Show all ${shown.lineCount} lines` : 'Show all';

  return (
    <View style={[styles.card, styles.codeCard, continuous]}>
      <View style={styles.codeHeader}>
        <AppText variant="footnote" weight="600" color="secondary" numberOfLines={1} style={styles.codeLanguage}>
          {language || 'Code'}
        </AppText>
        <CopyButton text={text} label="Copy this code" />
      </View>
      <Text style={styles.code}>{shown.text}</Text>
      {isOpen && shown.isClipped ? (
        <AppText variant="footnote" color="secondary" style={styles.codeNote}>
          The rest is too long to show here. Copy it to see all of it.
        </AppText>
      ) : null}
      {canFold ? (
        <PressableScale
          onPress={() => {
            haptic.selection();
            setIsOpen((open) => !open);
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
          containerStyle={styles.copyTouch}
          style={styles.copy}>
          <HugeiconsIcon
            icon={isOpen ? ArrowUp01Icon : ArrowDown01Icon}
            size={15}
            color={Colors.tint}
            strokeWidth={2}
          />
          <AppText variant="footnote" weight="600" color="tint">
            {isOpen ? 'Show less' : showAll}
          </AppText>
        </PressableScale>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  blocks: {
    flexShrink: 1,
    gap: 6,
  },
  card: {
    alignSelf: 'stretch',
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
    marginVertical: 2,
    borderRadius: Radius.md,
    backgroundColor: Colors.chatCard,
  },
  label: {
    marginBottom: 4,
  },
  codeCard: {
    paddingTop: 2,
    paddingBottom: 2,
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  codeLanguage: {
    flexShrink: 1,
  },
  code: {
    fontFamily: Fonts.mono,
    fontSize: 13,
    lineHeight: 19,
    color: Colors.label,
    paddingBottom: 8,
  },
  codeNote: {
    paddingBottom: 4,
  },
  copyTouch: {
    alignSelf: 'flex-start',
  },
  copy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
  },
}));

export default ReplyText;
