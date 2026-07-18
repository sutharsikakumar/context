/** Two-column grid of original saved items. */

import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import type { ReactElement } from 'react';

import { SavedItemCard } from '@/components/saved-items/SavedItemCard';
import { Spacing } from '@/constants/theme';
import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import type { SavedItem } from '@/types/saved-item';

export function SavedItemGrid({
  items,
  effectiveById,
  collectionNamesById,
  onPressItem,
  header,
  empty,
  refreshing,
  onRefresh,
  bottomInset = 0,
}: {
  items: SavedItem[];
  effectiveById?: ReadonlyMap<string, EffectiveMetadata>;
  collectionNamesById?: ReadonlyMap<string, string[]>;
  onPressItem: (item: SavedItem) => void;
  header?: ReactElement;
  empty?: ReactElement;
  refreshing?: boolean;
  onRefresh?: () => void;
  bottomInset?: number;
}) {
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      numColumns={2}
      columnWrapperStyle={styles.row}
      contentContainerStyle={[styles.content, { paddingBottom: bottomInset + Spacing.six }]}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={refreshing ?? false} onRefresh={onRefresh} />
        ) : undefined
      }
      renderItem={({ item }) => (
        <View style={styles.cell}>
          <SavedItemCard
            item={item}
            effective={effectiveById?.get(item.id)}
            collectionNames={collectionNamesById?.get(item.id)}
            onPress={onPressItem}
          />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.four,
  },
  row: {
    gap: Spacing.three,
  },
  cell: {
    flex: 1,
    maxWidth: '50%',
  },
});
