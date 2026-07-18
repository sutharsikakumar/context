/**
 * Collections screen (home). Rounded collection rows with system-generated
 * descriptions, a New collection row, a bottom GLOBAL search field, and the
 * black circular + button (Add item / New collection).
 *
 * Search results replace the list with original saved-item cards; clearing
 * restores the collections. No processing language anywhere.
 */

import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CollectionRow } from '@/components/collections/CollectionRow';
import { ActionMenu } from '@/components/common/ActionMenu';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { SavedItemGrid } from '@/components/saved-items/SavedItemGrid';
import { BottomSearchBar } from '@/components/search/BottomSearchBar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useCollections } from '@/hooks/collections/useCollections';
import { useSaveSharedItem } from '@/hooks/saved-items/useSaveSharedItem';
import { useSavedItems } from '@/hooks/saved-items/useSavedItems';
import { useSavedItemSearch } from '@/hooks/search/useSavedItemSearch';
import { useTheme } from '@/hooks/use-theme';
import { hasDemoData, seedDemoData } from '@/services/saved-items/demoData';
import type { Collection } from '@/types/collection';

export default function CollectionsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { collections, counts, loading, error, refresh } = useCollections();
  const { effectiveById } = useSavedItems();
  const search = useSavedItemSearch();
  const { save, retry, canRetry, error: saveError } = useSaveSharedItem();
  const [menuVisible, setMenuVisible] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const openCollection = useCallback(
    (collection: Collection) => {
      router.push({
        pathname: '/collections/[collectionId]',
        params: { collectionId: collection.id },
      });
    },
    [router],
  );

  // Development/demo picker until the native share extension ships.
  const addItemFromPicker = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.85,
    });
    if (picked.canceled || picked.assets.length === 0) return;
    const asset = picked.assets[0];
    await save({
      sourceType: asset.type === 'video' ? 'video' : 'image',
      localAssetUri: asset.uri,
      mimeType: asset.mimeType,
      originalFilename: asset.fileName ?? undefined,
      sourceApp: 'Photos',
    });
  }, [save]);

  const seedDemo = useCallback(async () => {
    setSeeding(true);
    try {
      if (!(await hasDemoData())) await seedDemoData();
      await refresh();
    } finally {
      setSeeding(false);
    }
  }, [refresh]);

  const showingResults = search.hasSearched;

  const menuOptions = useMemo(
    () => [
      { label: 'Add item', onPress: () => void addItemFromPicker() },
      { label: 'New collection', onPress: () => router.push('/modals/new-collection') },
      { label: seeding ? 'Adding demo items…' : 'Add demo items', onPress: () => void seedDemo() },
    ],
    [addItemFromPicker, router, seeding, seedDemo],
  );

  const header = (
    <View style={styles.header}>
      <ThemedText type="subtitle">Collections</ThemedText>
      {saveError ? (
        <ErrorState
          message="Couldn't save that item."
          onRetry={canRetry ? () => void retry() : undefined}
        />
      ) : null}
      {error ? <ErrorState message="Couldn't load your library." onRetry={() => void refresh()} /> : null}
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        {showingResults ? (
          <SavedItemGrid
            items={search.results}
            effectiveById={effectiveById}
            onPressItem={(item) =>
              router.push({ pathname: '/items/[itemId]', params: { itemId: item.id } })
            }
            header={
              <View style={styles.header}>
                <ThemedText type="subtitle">Results</ThemedText>
                {search.error ? <ErrorState message="Search failed — please try again." /> : null}
              </View>
            }
            empty={
              search.loading ? undefined : (
                <EmptyState
                  title="No saved items found"
                  message="Try a different phrase or remove a filter."
                />
              )
            }
          />
        ) : (
          <FlatList
            data={collections}
            keyExtractor={(collection) => collection.id}
            contentContainerStyle={styles.list}
            ListHeaderComponent={header}
            refreshing={loading}
            onRefresh={() => void refresh()}
            renderItem={({ item }) => (
              <CollectionRow
                collection={item}
                itemCount={counts.get(item.id)}
                onPress={openCollection}
              />
            )}
            ListEmptyComponent={
              loading ? undefined : (
                <EmptyState
                  title="No collections yet"
                  message="Create a collection or start saving items."
                />
              )
            }
            ListFooterComponent={
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/modals/new-collection')}
                style={[styles.newRow, { borderColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold">New collection</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  +
                </ThemedText>
              </Pressable>
            }
          />
        )}
        <BottomSearchBar
          placeholder="Search everything you've saved"
          active={showingResults}
          onSubmit={(query) => void search.search({ query })}
          onClear={search.clear}
          onAction={() => setMenuVisible(true)}
        />
      </SafeAreaView>
      <ActionMenu
        visible={menuVisible}
        options={menuOptions}
        onDismiss={() => setMenuVisible(false)}
      />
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
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
  },
  list: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
    paddingBottom: Spacing.four,
  },
  newRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    marginTop: Spacing.two,
  },
});
