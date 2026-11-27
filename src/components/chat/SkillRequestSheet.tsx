/**
 * SkillRequestSheet: ask for a skill that does not exist yet. It reaches the team through
 * the feedback endpoint, marked so requests are easy to find there.
 */

import { BottomSheet } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Radius, Typography, continuous } from '@/constants/theme';
import { showToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/api/client';
import { sendFeedback } from '@/lib/api/me';
import { haptic } from '@/lib/haptics';
import Constants from 'expo-constants';
import React, { useState } from 'react';
import { Platform, StyleSheet, TextInput } from 'react-native';

export const SKILL_REQUEST_PREFIX = 'Skill request: ';

export interface SkillRequestSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function SkillRequestSheet({ visible, onClose }: SkillRequestSheetProps) {
  const styles = useStyles();
  const Colors = usePalette();
  const [idea, setIdea] = useState('');
  const [isSending, setIsSending] = useState(false);
  const trimmed = idea.trim();

  const handleSend = async () => {
    if (!trimmed || isSending) return;

    setIsSending(true);
    try {
      await sendFeedback({
        message: `${SKILL_REQUEST_PREFIX}${trimmed}`,
        platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : undefined,
        app_version: Constants.expoConfig?.version,
      });
      setIdea('');
      haptic.success();
      showToast('Thanks! Your request was sent.');
      onClose();
    } catch (error) {
      // The sheet stays open with the text, so nothing the user wrote is lost.
      haptic.error();
      showToast(getErrorMessage(error, 'Could not send your request'));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Request a skill"
      dismissible={!isSending}
      leftAction={{ label: 'Cancel', onPress: onClose, disabled: isSending }}
      rightAction={{
        label: 'Send',
        onPress: () => void handleSend(),
        disabled: !trimmed,
        loading: isSending,
      }}>
      <TextInput
        style={[styles.input, continuous]}
        value={idea}
        onChangeText={setIdea}
        placeholder="What should a skill do for you?"
        placeholderTextColor={Colors.placeholder}
        selectionColor={Colors.tint}
        maxLength={1000}
        multiline
        textAlignVertical="top"
        accessibilityLabel="What should a skill do for you?"
      />
    </BottomSheet>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  input: {
    ...Typography.body,
    minHeight: 120,
    padding: 12,
    borderRadius: Radius.md,
    color: Colors.label,
    backgroundColor: Colors.secondaryGroupedBackground,
  },
}));

export default SkillRequestSheet;
