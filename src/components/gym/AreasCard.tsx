/**
 * What the last seven days trained, by part of the body. About ten sets a week is where
 * growth becomes reliable, so each bar fills towards that.
 */

import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText, Card } from '@/components/ui';
import { Radius, ScreenMargin } from '@/constants/theme';
import { makeStyles } from '@/context/ThemeContext';
import type { GymOverview } from '@/lib/api/types';
import { AREA_TITLES, AreaIcon } from './AreaIcon';

const WEEKLY_SETS = 10;

export function AreasCard({ areas }: { areas: GymOverview['areas'] }) {
  const styles = useStyles();
  return (
    <View style={styles.margin}>
      <AppText variant="footnote" color="secondary" style={styles.header}>
        LAST 7 DAYS
      </AppText>
      <Card style={styles.card}>
        <View style={styles.grid}>
          {areas.map(({ area, sets }) => (
            <View
              key={area}
              style={styles.cell}
              accessible
              accessibilityLabel={`${AREA_TITLES[area]}, ${sets} ${sets === 1 ? 'set' : 'sets'}`}>
              <AreaIcon area={area} size={34} dim={sets === 0} />
              <View style={styles.text}>
                <AppText variant="subheadline" weight="600" numberOfLines={1}>
                  {AREA_TITLES[area]}
                </AppText>
                <AppText variant="caption1" color="secondary" numberOfLines={1}>
                  {sets} {sets === 1 ? 'set' : 'sets'}
                </AppText>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${Math.min(100, (sets / WEEKLY_SETS) * 100)}%` }]} />
                </View>
              </View>
            </View>
          ))}
        </View>
      </Card>
    </View>
  );
}

const useStyles = makeStyles((Colors) =>
  StyleSheet.create({
    margin: {
      marginHorizontal: ScreenMargin,
      marginTop: 16,
    },
    header: {
      marginLeft: 16,
      marginBottom: 6,
    },
    card: {
      paddingVertical: 12,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      rowGap: 14,
    },
    cell: {
      width: '50%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingRight: 12,
    },
    text: {
      flex: 1,
      minWidth: 0,
    },
    track: {
      height: 4,
      borderRadius: Radius.pill,
      backgroundColor: Colors.quaternaryFill,
      overflow: 'hidden',
      marginTop: 4,
    },
    fill: {
      height: '100%',
      borderRadius: Radius.pill,
      backgroundColor: Colors.tint,
    },
  })
);
