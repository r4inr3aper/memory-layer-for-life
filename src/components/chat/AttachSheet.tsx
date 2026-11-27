/**
 * What the composer's plus opens: a choice first, so nothing jumps straight into a file
 * manager. A photo is the common case, so it comes first.
 */

import { Camera01Icon, Folder01Icon, Image01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native';
import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { AppText, BottomSheet, PressableScale } from '@/components/ui';
import { Radius, ScreenMargin, continuous } from '@/constants/theme';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { track } from '@/lib/analytics';
import type { AttachmentSource } from '@/lib/attachmentPicker';
import { haptic } from '@/lib/haptics';

const CHOICES: { source: AttachmentSource; label: string; hint: string; icon: IconSvgElement }[] = [
  { source: 'photos', label: 'Photos', hint: 'From your gallery', icon: Image01Icon },
  { source: 'camera', label: 'Camera', hint: 'Take one now', icon: Camera01Icon },
  { source: 'files', label: 'Files', hint: 'PDFs and images', icon: Folder01Icon },
];

export function AttachSheet({
  visible,
  onClose,
  onChoose,
}: {
  visible: boolean;
  onClose: () => void;
  onChoose: (source: AttachmentSource) => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  // A browser has no camera screen to open.
  const choices = CHOICES.filter((choice) => Platform.OS !== 'web' || choice.source !== 'camera');
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Add to your message" contentStyle={styles.sheet}>
      <View style={styles.row}>
        {choices.map((choice) => (
          <PressableScale
            key={choice.source}
            onPress={() => {
              haptic.light();
              track('attach_chosen', { source: choice.source });
              onChoose(choice.source);
            }}
            accessibilityRole="button"
            accessibilityLabel={choice.label}
            containerStyle={styles.cell}
            style={[styles.choice, continuous]}>
            <HugeiconsIcon icon={choice.icon} size={28} color={Colors.tint} strokeWidth={1.8} />
            <AppText variant="subheadline" weight="600">
              {choice.label}
            </AppText>
            <AppText variant="caption1" color="secondary" numberOfLines={1}>
              {choice.hint}
            </AppText>
          </PressableScale>
        ))}
      </View>
    </BottomSheet>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    sheet: {
      paddingHorizontal: ScreenMargin,
      paddingBottom: 12,
    },
    row: {
      flexDirection: 'row',
      gap: 10,
    },
    cell: {
      flex: 1,
    },
    choice: {
      minHeight: 108,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingHorizontal: 6,
      backgroundColor: Colors.secondaryGroupedBackground,
    },
  })
);
