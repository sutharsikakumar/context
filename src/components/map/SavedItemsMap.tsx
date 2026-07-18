/**
 * Map view for a set of saved items: markers for items with valid coordinates,
 * a bottom preview card showing the ORIGINAL item when a marker is selected,
 * and a compact tray counting items without map locations (which stay fully
 * available in card view).
 */

import { createElement, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/common/EmptyState';
import { MapItemPreview } from '@/components/map/MapItemPreview';
import { useMapRenderer } from '@/components/map/MapProvider';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import type { MapSelection } from '@/services/map/mapPoints';
import type { SavedItem } from '@/types/saved-item';

export function SavedItemsMap({
  selection,
  itemsById,
  effectiveById,
  onOpenItem,
}: {
  selection: MapSelection;
  itemsById: ReadonlyMap<string, SavedItem>;
  effectiveById: ReadonlyMap<string, EffectiveMetadata>;
  onOpenItem: (savedItemId: string) => void;
}) {
  const mapRenderer = useMapRenderer();
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const selectedItem = selectedId ? itemsById.get(selectedId) : undefined;

  if (selection.points.length === 0) {
    return (
      <View style={styles.container}>
        <EmptyState
          title="No mapped items yet"
          message="Items with detected locations will appear here."
        />
        {selection.unmappedCount > 0 ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.tray}>
            {selection.unmappedCount} {selection.unmappedCount === 1 ? 'item' : 'items'} without
            map locations — switch to cards to see them.
          </ThemedText>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {createElement(mapRenderer, {
        points: selection.points,
        selectedId,
        onSelectPoint: setSelectedId,
      })}
      {selection.unmappedCount > 0 ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.tray}>
          {selection.unmappedCount} more {selection.unmappedCount === 1 ? 'item' : 'items'}{' '}
          without map locations
        </ThemedText>
      ) : null}
      {selectedItem ? (
        <MapItemPreview
          item={selectedItem}
          effective={effectiveById.get(selectedItem.id)}
          onOpen={() => onOpenItem(selectedItem.id)}
          onDismiss={() => setSelectedId(undefined)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  tray: {
    textAlign: 'center',
    paddingVertical: Spacing.one,
  },
});
