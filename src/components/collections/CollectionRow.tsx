/**
 * Rounded collection row: name, system-generated description, optional count,
 * pin/favorite state, chevron. Compact and low-noise.
 */

import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { describeCollection } from '@/services/collections/collectionMeta';
import type { Collection } from '@/types/collection';

export function CollectionRow({
  collection,
  itemCount,
  onPress,
}: {
  collection: Collection;
  itemCount?: number;
  onPress: (collection: Collection) => void;
}) {
  const theme = useTheme();
  const markers = [
    collection.isPinned ? '📌' : undefined,
    collection.isFavorite ? '★' : undefined,
  ].filter(Boolean);

  return (
    <Pressable
      onPress={() => onPress(collection)}
      accessibilityRole="button"
      style={[
        styles.row,
        { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundSelected },
      ]}>
      <View style={styles.text}>
        <View style={styles.titleLine}>
          <ThemedText type="smallBold" numberOfLines={1} style={styles.title}>
            {collection.name}
          </ThemedText>
          {markers.length > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {markers.join(' ')}
            </ThemedText>
          ) : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {describeCollection(collection, itemCount)}
        </ThemedText>
      </View>
      <View style={styles.trailing}>
        {itemCount !== undefined ? (
          <ThemedText type="small" themeColor="textSecondary">
            {itemCount}
          </ThemedText>
        ) : null}
        <ThemedText type="small" themeColor="textSecondary">
          ›
        </ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    gap: Spacing.three,
  },
  text: {
    flex: 1,
    gap: 1,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  title: {
    fontSize: 16,
    flexShrink: 1,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
});
