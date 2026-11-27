/**
 * EditAgentModal Component
 *
 * Name and avatar: the avatar large with the name under it, a row of faces to pick from, and
 * an option to use a photo.
 *
 * Edits the saved agent profile (`AgentProfileContext`), which persists on the backend.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { ScreenMargin, Typography } from '@/constants/theme';
import { AGENT_ICONS } from '@/constants/agentIcons';
import { AGENT_NAME_MAX_LENGTH, useAgentProfile } from '@/context/AgentProfileContext';
import { showToast } from '@/context/ToastContext';
import { getErrorMessage } from '@/lib/api/client';
import { pickAvatarImage } from '@/lib/customAvatar';
import { haptic } from '@/lib/haptics';
import type { AgentProfile } from '@/types';
import { AppText } from '@/components/ui/AppText';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { PressableScale } from '@/components/ui/PressableScale';
import { MascotAvatar } from './MascotAvatar';

export interface EditAgentModalProps {
  visible: boolean;
  onClose: () => void;
}

export const EditAgentModal: React.FC<EditAgentModalProps> = ({ visible, onClose }) => {
  const styles = useStyles();
  const Colors = usePalette();
  const { profile, saveProfile, customAvatarUri, setCustomAvatar } = useAgentProfile();
  const [name, setName] = useState(profile.name);
  const [selectedIcon, setSelectedIcon] = useState(profile.icon);
  const [isSaving, setIsSaving] = useState(false);
  // undefined: the saved photo is unchanged; null: remove it; a string: a newly picked one.
  const [pendingPhoto, setPendingPhoto] = useState<string | null | undefined>(undefined);
  const photoUri = pendingPhoto === undefined ? customAvatarUri : pendingPhoto;

  const handleChoosePhoto = async () => {
    try {
      const uri = await pickAvatarImage();
      if (uri) {
        haptic.selection();
        setPendingPhoto(uri);
      }
    } catch (error) {
      haptic.error();
      showToast(getErrorMessage(error, 'Could not use that image'));
    }
  };

  // Start from the saved profile every time the modal opens.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setName(profile.name);
      setSelectedIcon(profile.icon);
      setPendingPhoto(undefined);
    }
  }

  const handleSave = async () => {
    if (isSaving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      showToast('Give it a name.');
      return;
    }

    const changes: Partial<AgentProfile> = {};
    if (trimmed !== profile.name) changes.name = trimmed;
    if (selectedIcon !== profile.icon) changes.icon = selectedIcon;
    if (Object.keys(changes).length === 0 && pendingPhoto === undefined) {
      onClose();
      return;
    }

    setIsSaving(true);
    try {
      if (Object.keys(changes).length > 0) await saveProfile(changes);
      if (pendingPhoto !== undefined) await setCustomAvatar(pendingPhoto);
      haptic.success();
      showToast('Saved');
      onClose();
    } catch (error) {
      console.error('Failed to save the agent profile:', error);
      haptic.error();
      showToast(getErrorMessage(error, 'Could not save your changes'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissible={!isSaving}
      title="Edit"
      leftAction={{ label: 'Cancel', onPress: onClose }}
      rightAction={{
        label: 'Save',
        onPress: () => void handleSave(),
        disabled: !name.trim(),
        loading: isSaving,
      }}
      scrollable>
      <View style={styles.hero}>
        <MascotAvatar size={104} icon={selectedIcon} imageUri={photoUri} color={Colors.tint} />
        <TextInput
          style={styles.name}
          value={name}
          onChangeText={setName}
          placeholder="Name"
          placeholderTextColor={Colors.placeholder}
          maxLength={AGENT_NAME_MAX_LENGTH}
          returnKeyType="done"
          onSubmitEditing={() => void handleSave()}
          accessibilityLabel="Name"
        />
      </View>

      <View style={styles.options}>
        {AGENT_ICONS.map((icon) => {
          const isSelected = selectedIcon === icon.key && !photoUri;
          return (
            <Pressable
              key={icon.key}
              style={[styles.option, isSelected && styles.optionSelected]}
              onPress={() => {
                if (isSelected) return;
                haptic.selection();
                setSelectedIcon(icon.key);
                setPendingPhoto(null);
              }}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={`${icon.label} avatar`}
              accessibilityState={{ selected: isSelected }}>
              <MascotAvatar size={44} icon={icon.key} color={Colors.tint} />
            </Pressable>
          );
        })}
      </View>

      <PressableScale
        onPress={() => void (photoUri ? setPendingPhoto(null) : handleChoosePhoto())}
        accessibilityRole="button"
        accessibilityLabel={photoUri ? 'Remove the photo' : 'Use a photo'}
        style={styles.photo}>
        <AppText variant="subheadline" weight="600" color={photoUri ? 'destructive' : 'tint'}>
          {photoUri ? 'Remove photo' : 'Use a photo'}
        </AppText>
      </PressableScale>
    </BottomSheet>
  );
};

const useStyles = makeStyles((Colors) => StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: 16,
    paddingTop: 12,
    paddingBottom: 24,
  },
  name: {
    ...Typography.title2,
    fontWeight: '700',
    textAlign: 'center',
    alignSelf: 'stretch',
    color: Colors.label,
    paddingVertical: 4,
    marginHorizontal: ScreenMargin,
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: ScreenMargin,
  },
  option: {
    padding: 3,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  optionSelected: {
    borderColor: Colors.tint,
  },
  photo: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
    marginTop: 12,
    marginBottom: 8,
  },
}));

export default EditAgentModal;
