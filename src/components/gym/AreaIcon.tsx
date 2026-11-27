/** The part of the body something trained, as a small glyph on a soft circle. */

import {
  BackMuscleBodyIcon,
  BodyPartLegIcon,
  BodyPartMuscleIcon,
  BodyPartSixPackIcon,
  Dumbbell01Icon,
  EquipmentChestPressIcon,
  RunningShoesIcon,
  ShoulderIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react-native';
import React from 'react';
import { View } from 'react-native';
import { usePalette } from '@/context/ThemeContext';

const ICONS: Record<string, IconSvgElement> = {
  chest: EquipmentChestPressIcon,
  back: BackMuscleBodyIcon,
  shoulders: ShoulderIcon,
  arms: BodyPartMuscleIcon,
  legs: BodyPartLegIcon,
  core: BodyPartSixPackIcon,
  cardio: RunningShoesIcon,
};

export const AREA_TITLES: Record<string, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  arms: 'Arms',
  legs: 'Legs',
  core: 'Core',
  cardio: 'Cardio',
  other: 'Other',
};

export function AreaIcon({
  area,
  size = 30,
  dim = false,
}: {
  area: string;
  size?: number;
  dim?: boolean;
}) {
  const Colors = usePalette();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.quaternaryFill,
      }}>
      <HugeiconsIcon
        icon={ICONS[area] ?? Dumbbell01Icon}
        size={Math.round(size * 0.62)}
        color={dim ? Colors.tertiaryLabel : Colors.tint}
        strokeWidth={1.8}
      />
    </View>
  );
}
