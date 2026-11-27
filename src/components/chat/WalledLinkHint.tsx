/**
 * WalledLinkHint: shown above the composer when the message holds a link to a post that
 * needs a sign-in (LinkedIn, Instagram, ...). Zoop cannot open those from a link, so
 * this offers the two ways to give it the post: paste its text, or attach a screenshot.
 */

import { Button } from '@/components/ui/Button';
import { AppText } from '@/components/ui/AppText';
import { makeStyles } from '@/context/ThemeContext';
import { Radius, continuous } from '@/constants/theme';
import { ClipboardIcon, Image01Icon } from '@hugeicons/core-free-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';

export interface WalledLinkHintProps {
  /** The site's name, e.g. "LinkedIn". */
  site: string;
  agentName: string;
  onPasteText: () => void;
  onAddScreenshot: () => void;
}

export function WalledLinkHint({ site, agentName, onPasteText, onAddScreenshot }: WalledLinkHintProps) {
  const styles = useStyles();
  return (
    <View style={[styles.card, continuous]} accessibilityRole="summary">
      <AppText variant="subheadline" weight="600">
        {agentName} can&apos;t open {site} posts
      </AppText>
      <AppText variant="footnote" color="secondary" style={styles.body}>
        {site} only shows posts to signed-in people. Add the post so {agentName} can read it:
      </AppText>
      <View style={styles.actions}>
        <Button
          title="Paste post text"
          icon={ClipboardIcon}
          variant="tinted"
          size="small"
          onPress={onPasteText}
        />
        <Button
          title="Add screenshot"
          icon={Image01Icon}
          variant="tinted"
          size="small"
          onPress={onAddScreenshot}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  card: {
    marginBottom: 8,
    padding: 12,
    borderRadius: Radius.md,
    backgroundColor: Colors.chatCard,
    gap: 2,
  },
  body: {
    marginBottom: 8,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
}));

export default WalledLinkHint;
