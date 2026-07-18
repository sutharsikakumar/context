/**
 * Add-to-collection sheet, two directions:
 *   ?itemId=…        → choose collections for one saved item
 *   ?collectionId=…  → choose existing saved items to add to one collection
 * Toggling off performs a manual removal (records an exclusion). Items are
 * never deleted here.
 */

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/common/EmptyState';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useLibrary } from '@/hooks/library/library-context';
import { useTheme } from '@/hooks/use-theme';
import {
  addToCollection,
  removeFromCollection,
} from '@/services/collections/collectionMembershipService';

export default function AddToCollectionModal() {
  const router = useRouter();
  const theme = useTheme();
  const library = useLibrary();
  const { itemId, collectionId } = useLocalSearchParams<{
    itemId?: string;
    collectionId?: string;
  }>();
  const [busyId, setBusyId] = useState<string | null>(null);

  const memberPairs = useMemo(() => {
    const set = new Set<string>();
    for (const m of library.memberships) set.add(`${m.collectionId}:${m.savedItemId}`);
    return set;
  }, [library.memberships]);

  const toggle = async (targetCollectionId: string, targetItemId: string) => {
    const key = `${targetCollectionId}:${targetItemId}`;
    setBusyId(key);
    try {
      if (memberPairs.has(key)) {
        await removeFromCollection(targetCollectionId, targetItemId);
      } else {
        await addToCollection(targetCollectionId, targetItemId);
      }
      await library.refreshMetadata();
    } finally {
      setBusyId(null);
    }
  };

  // Mode A: pick collections for an item. Excludes system collections that are
  // derived (View all / Unsorted) since membership there is automatic.
  if (itemId) {
    const collections = library.collections.filter(
      (c) => c.systemKey !== 'view_all' && c.systemKey !== 'unsorted',
    );
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <View style={styles.header}>
            <ThemedText type="subtitle">Add to collection</ThemedText>
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <ThemedText themeColor="textSecondary">Done</ThemedText>
            </Pressable>
          </View>
          <FlatList
            data={collections}
            keyExtractor={(c) => c.id}
            contentContainerStyle={styles.list}
            renderItem={({ item: collection }) => {
              const key = `${collection.id}:${itemId}`;
              const isMember = memberPairs.has(key);
              return (
                <Pressable
                  onPress={() => void toggle(collection.id, itemId)}
                  disabled={busyId === key}
                  style={[styles.row, { backgroundColor: theme.backgroundElement }]}>
                  <ThemedText type="small">{collection.name}</ThemedText>
                  <ThemedText type="smallBold">{isMember ? '✓' : '+'}</ThemedText>
                </Pressable>
              );
            }}
            ListEmptyComponent={
              <EmptyState
                title="No collections yet"
                message="Create a collection or start saving items."
              />
            }
          />
        </SafeAreaView>
      </ThemedView>
    );
  }

  // Mode B: pick items for a collection.
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <ThemedText type="subtitle">Add items</ThemedText>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <ThemedText themeColor="textSecondary">Done</ThemedText>
          </Pressable>
        </View>
        <FlatList
          data={library.items}
          keyExtractor={(i) => i.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => {
            if (!collectionId) return null;
            const key = `${collectionId}:${item.id}`;
            const isMember = memberPairs.has(key);
            const label =
              item.originalSharedText?.slice(0, 60) ??
              item.originalFilename ??
              item.originalUrl ??
              'Saved item';
            return (
              <Pressable
                onPress={() => void toggle(collectionId, item.id)}
                disabled={busyId === key}
                style={[styles.row, { backgroundColor: theme.backgroundElement }]}>
                <ThemedText type="small" numberOfLines={1} style={styles.rowLabel}>
                  {label}
                </ThemedText>
                <ThemedText type="smallBold">{isMember ? '✓' : '+'}</ThemedText>
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              title="Nothing here yet"
              message="Add saved items or share something into this collection."
            />
          }
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.four,
  },
  list: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
    paddingBottom: Spacing.four,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    gap: Spacing.three,
  },
  rowLabel: {
    flexShrink: 1,
  },
});
