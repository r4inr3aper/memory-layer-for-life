/**
 * OfferCard: a product under a reply. Everything on it passed the backend's check: the
 * price is on the page it links to, stock was read from that page by code, and the time
 * is when it was read. A price that could not be confirmed says so instead of showing one.
 */

import { AppText, Button, Card } from '@/components/ui';
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Radius, continuous } from '@/constants/theme';
import type { OfferNote } from '@/lib/api/types';
import { offerSource, offerStock } from '@/lib/offers';
import { LinkSquare02Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react-native';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Hues } from '@/constants/colors';

const STOCK_COLORS = {
  good: Hues.green,
  bad: Hues.red,
  plain: Hues.gray,
} as const;

export function OfferCard({
  offer,
  onOpen,
}: {
  offer: OfferNote;
  onOpen: (url: string) => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const stock = offerStock(offer);
  return (
    <Card style={styles.card}>
      {offer.pick ? (
        <View style={[styles.pick, continuous]}>
          <HugeiconsIcon icon={Tick02Icon} size={13} color={Colors.white} strokeWidth={2.6} />
          <AppText variant="caption1" weight="600" color={Colors.white}>
            My pick
          </AppText>
        </View>
      ) : null}

      <AppText variant="subheadline" weight="600">
        {offer.product}
      </AppText>

      {offer.price ? (
        <AppText variant="title3" weight="700">
          {offer.price}
        </AppText>
      ) : (
        <AppText variant="subheadline" color="secondary">
          Price not confirmed
        </AppText>
      )}

      {offer.source === 'screenshot' ? null : (
        <View style={styles.stock}>
          <View style={[styles.dot, { backgroundColor: STOCK_COLORS[stock.tone] }]} />
          <AppText variant="footnote" color="secondary">
            {stock.label}
          </AppText>
        </View>
      )}

      <AppText variant="caption1" color="secondary">
        {offerSource(offer)}
      </AppText>

      {offer.url ? (
        <Button
          title={offer.seller ? `Open ${offer.seller}` : 'Open'}
          icon={LinkSquare02Icon}
          variant="tinted"
          size="small"
          onPress={() => onOpen(offer.url as string)}
          accessibilityLabel={`Open ${offer.product} on ${offer.seller}`}
        />
      ) : null}
    </Card>
  );
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  card: {
    backgroundColor: Colors.chatCard,
    gap: 4,
  },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 4,
    borderRadius: Radius.pill,
    backgroundColor: Hues.green,
  },
  stock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
}));

export default OfferCard;
