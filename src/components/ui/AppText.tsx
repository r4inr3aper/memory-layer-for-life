/**
 * AppText: text in one of the iOS text styles (Typography), in a label color.
 *
 *   <AppText variant="headline">Title</AppText>
 *   <AppText variant="footnote" color="secondary">Detail</AppText>
 *
 * `weight` emphasizes without changing size, as iOS's bold variants do.
 */

import React from 'react';
import { Text, type TextProps, type TextStyle } from 'react-native';

import { Display, type DisplayVariant, Typography, type TypographyVariant } from '@/constants/theme';
import { makeStyles } from '@/context/ThemeContext';

export type TextTone =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'tint'
  | 'destructive'
  | 'success'
  | 'inverse';

const useTones = makeStyles((Colors): Record<TextTone, string> => ({
  primary: Colors.label,
  secondary: Colors.secondaryLabel,
  tertiary: Colors.tertiaryLabel,
  tint: Colors.tint,
  destructive: Colors.systemRed,
  success: Colors.systemGreen,
  inverse: Colors.white,
}));

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  /** The big type of Today and Moves, in place of `variant`. */
  display?: DisplayVariant;
  /** A label tone, or any color. */
  color?: TextTone | (string & {});
  weight?: TextStyle['fontWeight'];
  align?: TextStyle['textAlign'];
}

export function AppText({
  variant = 'body',
  display,
  color = 'primary',
  weight,
  align,
  style,
  ...props
}: AppTextProps) {
  const tones = useTones();
  const tone = color in tones ? tones[color as TextTone] : color;
  return (
    <Text
      {...props}
      style={[
        display ? Display[display] : Typography[variant],
        { color: tone },
        weight !== undefined && { fontWeight: weight },
        align !== undefined && { textAlign: align },
        style,
      ]}
    />
  );
}

export default AppText;
