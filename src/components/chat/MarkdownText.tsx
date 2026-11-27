/**
 * MarkdownText Component
 *
 * Renders an assistant reply as Markdown, in the iOS body style the chat bubbles use
 * (17 pt in the label color; headings step up through the iOS text styles). Uses
 * `react-native-marked`'s `useMarkdown` hook, which returns plain elements; its default
 * component is a FlatList, which must not be nested in the chat's ScrollView.
 * Links open in the browser. Lists are drawn here: the library's sit their markers below
 * the text and space wrapped items differently from one-line items.
 */

import type { Palette } from '@/constants/colors';
import { makeStyles } from '@/context/ThemeContext';
import { Fonts, Hairline, Radius, Typography, continuous } from '@/constants/theme';
import React, { memo, type ReactNode } from 'react';
import { StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import {
  Renderer,
  useMarkdown,
  type MarkedStyles,
  type useMarkdownHookOptions,
} from 'react-native-marked';

type ListStyles = ReturnType<typeof listStyles>;

/** Everything the reply's Markdown is drawn with, for one appearance. */
const useMarkdownTheme = makeStyles((Colors) => {
const BODY_TEXT = {
  ...Typography.body,
  color: Colors.label,
} as const;

const MONO_TEXT = {
  ...BODY_TEXT,
  fontFamily: Fonts.mono,
  fontStyle: 'normal',
  letterSpacing: 0,
} as const;

const MARKDOWN_STYLES: MarkedStyles = {
  text: BODY_TEXT,
  paragraph: { paddingVertical: 4 },
  strong: { ...BODY_TEXT, fontWeight: '700' },
  em: { ...BODY_TEXT, fontStyle: 'italic' },
  strikethrough: { ...BODY_TEXT, textDecorationLine: 'line-through' },
  link: {
    ...BODY_TEXT,
    color: Colors.tint,
    fontStyle: 'normal',
    textDecorationLine: 'underline',
  },
  h1: {
    ...BODY_TEXT,
    ...Typography.title3,
    fontWeight: '700',
    marginVertical: 4,
    paddingBottom: 0,
    borderBottomWidth: 0,
  },
  h2: {
    ...BODY_TEXT,
    ...Typography.headline,
    marginVertical: 4,
    paddingBottom: 0,
    borderBottomWidth: 0,
  },
  // Headings and lone bold lines both arrive here: a section label within a reply.
  h3: { ...BODY_TEXT, ...Typography.headline, marginTop: 8, marginBottom: 1 },
  h4: { ...BODY_TEXT, fontWeight: '600', marginVertical: 2 },
  h5: { ...BODY_TEXT, fontWeight: '600', marginVertical: 2 },
  h6: { ...BODY_TEXT, ...Typography.subheadline, fontWeight: '600', marginVertical: 2 },
  codespan: {
    ...MONO_TEXT,
    fontSize: 15,
    fontWeight: '400',
    backgroundColor: Colors.chatCard,
  },
  code: {
    ...continuous,
    padding: 10,
    marginVertical: 4,
    borderRadius: Radius.sm,
    backgroundColor: Colors.chatCard,
  },
  codeText: { ...MONO_TEXT, fontSize: 14, lineHeight: 19 },
  blockquote: {
    borderLeftColor: Colors.separator,
    borderLeftWidth: 3,
    paddingLeft: 10,
    opacity: 0.9,
  },
  hr: { borderBottomColor: Colors.separator, borderBottomWidth: Hairline, marginVertical: 6 },
  li: BODY_TEXT,
  list: { marginVertical: 4 },
  table: { borderColor: Colors.separator, marginVertical: 4 },
  tableCell: { padding: 6 },
};

const styles = listStyles(Colors, BODY_TEXT);
const MARKDOWN_OPTIONS: useMarkdownHookOptions = {
  colorScheme: Colors.label === '#FFFFFF' ? 'dark' : 'light',
  styles: MARKDOWN_STYLES,
  renderer: new ChatRenderer(styles),
  theme: {
    colors: {
      text: Colors.label,
      link: Colors.tint,
      code: Colors.chatCard,
      border: Colors.separator,
    },
  },
};
return { styles, options: MARKDOWN_OPTIONS };
});

// Not selectable: the bubble itself is pressable, and selection would fight its touches.
class ChatRenderer extends Renderer {
  private readonly styles: ListStyles;

  constructor(styles: ListStyles) {
    super({ selectable: false });
    this.styles = styles;
  }

  list(
    ordered: boolean,
    li: ReactNode[],
    _listStyle?: ViewStyle,
    _textStyle?: TextStyle,
    startIndex = 1,
  ): ReactNode {
    return (
      <View key={this.getKey()} style={this.styles.list}>
        {li.map((item, index) => (
          <View key={index} style={this.styles.listRow}>
            <Text style={[this.styles.marker, ordered && this.styles.markerNumber]}>
              {ordered ? `${startIndex + index}.` : '•'}
            </Text>
            <View style={this.styles.listBody}>{item}</View>
          </View>
        ))}
      </View>
    );
  }

  // Indented code and any table that reach here wrap: nothing in a bubble scrolls sideways,
  // because a sideways scroller there fights the swipe that opens the chat list.
  code(
    text: string,
    _language?: string,
    containerStyle?: ViewStyle,
    textStyle?: TextStyle,
  ): ReactNode {
    return (
      <View key={this.getKey()} style={containerStyle}>
        <Text style={textStyle}>{text}</Text>
      </View>
    );
  }

  table(header: ReactNode[][], rows: ReactNode[][][]): ReactNode {
    return (
      <View key={this.getKey()} style={this.styles.list}>
        {[header, ...rows].map((row, rowIndex) => (
          <View key={rowIndex} style={this.styles.tableRow}>
            {row.map((cell, cellIndex) => (
              <Text key={cellIndex} style={this.styles.tableCell}>
                {cell}
              </Text>
            ))}
          </View>
        ))}
      </View>
    );
  }
}


function MarkdownTextBase({ text }: { text: string }) {
  const { styles, options } = useMarkdownTheme();
  const elements = useMarkdown(text, options);
  return <View style={styles.container}>{elements}</View>;
}

export const MarkdownText = memo(MarkdownTextBase);

function listStyles(Colors: Palette, BODY_TEXT: TextStyle) {
  return StyleSheet.create({
    container: {
      flexShrink: 1,
    },
    list: {
      gap: 4,
      paddingVertical: 4,
    },
    listRow: {
      flexDirection: 'row',
    },
    // The body style and line height of the text beside it, so they share a baseline.
    marker: {
      ...BODY_TEXT,
      width: 16,
      color: Colors.secondaryLabel,
    },
    markerNumber: {
      width: 24,
      fontVariant: ['tabular-nums'],
    },
    listBody: {
      flex: 1,
    },
    tableRow: {
      gap: 1,
    },
    tableCell: {
      ...BODY_TEXT,
    },
  });
}
