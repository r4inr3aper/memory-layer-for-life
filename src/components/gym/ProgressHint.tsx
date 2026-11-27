/** Beside a lift: its small line over the change in words. Words carry it, not colour alone. */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';

export function ProgressHint({
  label,
  improving,
  chart,
}: {
  label: string | null;
  improving: boolean | null;
  chart: React.ReactNode;
}) {
  return (
    <View style={styles.column}>
      {chart}
      {label ? (
        <AppText variant="caption2" weight="600" color={improving ? 'success' : 'secondary'} numberOfLines={1}>
          {label}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  column: {
    alignItems: 'flex-end',
    gap: 1,
  },
});
