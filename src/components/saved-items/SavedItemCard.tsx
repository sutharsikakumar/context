/**
 * A saved-item card: the original content dominant, muted metadata below.
 * The card component is stable — enrichment only adds metadata lines around
 * the same original preview (no replacement, no status transitions).
 */

import { Pressable, StyleSheet, View } from 'react-native';

import { SavedItemMetadata } from '@/components/saved-items/SavedItemMetadata';
import { SavedItemOriginalPreview } from '@/components/saved-items/SavedItemOriginalPreview';
import { Spacing } from '@/constants/theme';
import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import type { SavedItem } from '@/types/saved-item';

export function SavedItemCard({
  item,
  effective,
  collectionNames,
  onPress,
}: {
  item: SavedItem;
  effective?: EffectiveMetadata;
  collectionNames?: string[];
  onPress?: (item: SavedItem) => void;
}) {
  return (
    <Pressable
      onPress={onPress ? () => onPress(item) : undefined}
      accessibilityRole="button"
      style={styles.card}>
      <SavedItemOriginalPreview item={item} compact />
      <View style={styles.meta}>
        <SavedItemMetadata
          item={item}
          effective={effective}
          collectionNames={collectionNames}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.two,
  },
  meta: {
    paddingHorizontal: Spacing.half,
  },
});
