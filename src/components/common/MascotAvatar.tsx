/**
 * MascotAvatar Component
 *
 * The assistant's face: the Zoop logo, an emoji on a soft tint, or a photo from the phone.
 * Drawn with `expo-image`, which keeps the logo in memory once decoded.
 */

import { Image, type ImageStyle } from 'expo-image';
import React from 'react';
import { StyleSheet, StyleProp, Text, View } from 'react-native';
import { makeStyles } from '@/context/ThemeContext';
import { agentIconEmoji, DEFAULT_AGENT_ICON } from '@/constants/agentIcons';
import { Hues } from '@/constants/colors';

export interface MascotAvatarProps {
  /** Avatar diameter in pixels (defaults to 54) */
  size?: number;
  /** Avatar icon key (see `AGENT_ICONS`); 'zoop' (and anything unknown) draws the logo */
  icon?: string;
  /** A photo from the phone; when set it replaces the icon */
  imageUri?: string | null;
  /** Accent color for emoji avatar backgrounds */
  color?: string;
  /** Optional custom image style */
  style?: StyleProp<ImageStyle>;
}

export const MascotAvatar: React.FC<MascotAvatarProps> = ({
  size = 54,
  icon = DEFAULT_AGENT_ICON,
  imageUri,
  color = Hues.blue,
  style,
}) => {
  const styles = useStyles();
  if (imageUri) {
    return (
      <Image
        source={{ uri: imageUri }}
        style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }, style]}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={0}
      />
    );
  }
  const emoji = agentIconEmoji(icon);
  if (emoji) {
    return (
      <View
        style={[
          styles.emojiAvatar,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: `${color}22`,
          },
          style as any,
        ]}>
        <Text style={[styles.emojiText, { fontSize: Math.round(size * 0.52) }]}>
          {emoji}
        </Text>
      </View>
    );
  }

  return (
    <Image
      source={require('../../../assets/zoop.jpg')}
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }, style]}
      contentFit="cover"
      cachePolicy="memory"
      transition={0}
    />
  );
};

const useStyles = makeStyles((Colors) => StyleSheet.create({
  avatar: {
    backgroundColor: Colors.avatarPreviewBg,
  },
  emojiAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    textAlign: 'center',
    includeFontPadding: false,
    lineHeight: undefined,
  },
}));

export default MascotAvatar;
