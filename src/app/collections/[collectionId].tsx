/**
 * Collection detail: Cards / Map toggle (persisted per collection), compact
 * filter chips, collection-scoped search (with a visible action to broaden to
 * all items), and the bottom + menu. Content is always the original items.
 */

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CollectionViewToggle } from '@/components/collections/CollectionViewToggle';
import { ActionMenu } from '@/components/common/ActionMenu';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { FilterChip } from '@/components/common/FilterChip';
import { SavedItemGrid } from '@/components/saved-items/SavedItemGrid';
import { SavedItemsMap } from '@/components/map/SavedItemsMap';
import { BottomSearchBar } from '@/components/search/BottomSearchBar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useCollection } from '@/hooks/collections/useCollection';
import { useLibrary } from '@/hooks/library/library-context';
import { useMappedSavedItems } from '@/hooks/map/useMappedSavedItems';
import { useSavedItemSearch } from '@/hooks/search/useSavedItemSearch';
import { updateCollection } from '@/services/collections/collectionsService';
import type { SavedItemPrimaryType } from '@/types/annotation';
import type { CollectionView } from '@/types/collection';

const TYPE_CHIPS: { label: string; type: SavedItemPrimaryType | null }[] = [
  { label: 'All', type: null },
  { label: 'Events', type: 'event' },
  { label: 'Food', type: 'food' },
  { label: 'Places', type: 'place' },
];

export default function CollectionDetailScreen() {
  const router = useRouter();
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const { collection, items, effectiveById, loading, error, refresh } =
    useCollection(collectionId);
  const library = useLibrary();
  const search = useSavedItemSearch();

  const [view, setView] = useState<CollectionView | null>(null);
  const [typeFilter, setTypeFilter] = useState<SavedItemPrimaryType | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [searchScope, setSearchScope] = useState<'collection' | 'all'>('collection');
  const [lastQuery, setLastQuery] = useState('');

  const activeView: CollectionView = view ?? collection?.defaultView ?? 'cards';

  const changeView = useCallback(
    (next: CollectionView) => {
      setView(next);
      // Persist the preferred default view on the collection itself.
      if (collection && collection.defaultView !== next) {
        void updateCollection(collection.id, { defaultView: next }).then(() => library.refresh());
      }
    },
    [collection, library],
  );

  const toggleFavorite = useCallback(() => {
    if (!collection) return;
    void updateCollection(collection.id, { isFavorite: !collection.isFavorite }).then(() =>
      library.refresh(),
    );
  }, [collection, library]);

  const filteredItems = useMemo(() => {
    if (!typeFilter) return items;
    return items.filter((item) => effectiveById.get(item.id)?.primaryType === typeFilter);
  }, [items, effectiveById, typeFilter]);

  const itemsById = useMemo(() => new Map(filteredItems.map((i) => [i.id, i])), [filteredItems]);
  const mapSelection = useMappedSavedItems(filteredItems, effectiveById);

  const collectionNamesById = useMemo(() => {
    const nameById = new Map(library.collections.map((c) => [c.id, c.name]));
    const map = new Map<string, string[]>();
    for (const membership of library.memberships) {
      const name = nameById.get(membership.collectionId);
      if (!name) continue;
      const list = map.get(membership.savedItemId) ?? [];
      list.push(name);
      map.set(membership.savedItemId, list);
    }
    return map;
  }, [library.collections, library.memberships]);

  const openItem = useCallback(
    (itemId: string) => {
      router.push({ pathname: '/items/[itemId]', params: { itemId } });
    },
    [router],
  );

  const runSearch = useCallback(
    (query: string, scope: 'collection' | 'all') => {
      setLastQuery(query);
      setSearchScope(scope);
      void search.search({
        query,
        collectionId: scope === 'collection' ? collectionId : undefined,
      });
    },
    [search, collectionId],
  );

  const showingResults = search.hasSearched;

  const headerBar = (
    <View style={styles.headerBar}>
      <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
        <ThemedText type="default">‹ Back</ThemedText>
      </Pressable>
      <View style={styles.headerActions}>
        <Pressable onPress={toggleFavorite} hitSlop={8} accessibilityRole="button">
          <ThemedText type="default" themeColor={collection?.isFavorite ? 'text' : 'textSecondary'}>
            {collection?.isFavorite ? '★' : '☆'}
          </ThemedText>
        </Pressable>
        <CollectionViewToggle view={activeView} onChange={changeView} />
      </View>
    </View>
  );

  const titleBlock = (
    <View style={styles.titleBlock}>
      <ThemedText type="subtitle" numberOfLines={1}>
        {collection?.name ?? ''}
      </ThemedText>
      <View style={styles.chips}>
        {TYPE_CHIPS.map((chip) => (
          <FilterChip
            key={chip.label}
            label={chip.label}
            active={typeFilter === chip.type}
            onPress={() => setTypeFilter(chip.type)}
          />
        ))}
      </View>
      {error ? <ErrorState message="Couldn't load this collection." onRetry={() => void refresh()} /> : null}
    </View>
  );

  const searchHeader = (
    <View style={styles.titleBlock}>
      <ThemedText type="subtitle">Results</ThemedText>
      <View style={styles.chips}>
        <ThemedText type="small" themeColor="textSecondary">
          {searchScope === 'collection' ? `In ${collection?.name ?? 'collection'}` : 'All items'}
        </ThemedText>
        {searchScope === 'collection' ? (
          <Pressable onPress={() => runSearch(lastQuery, 'all')} hitSlop={8}>
            <ThemedText type="smallBold">Search all items</ThemedText>
          </Pressable>
        ) : null}
      </View>
      {search.error ? <ErrorState message="Search failed — please try again." /> : null}
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        {headerBar}
        {showingResults ? (
          <SavedItemGrid
            items={search.results}
            effectiveById={effectiveById}
            collectionNamesById={collectionNamesById}
            onPressItem={(item) => openItem(item.id)}
            header={searchHeader}
            empty={
              search.loading ? undefined : (
                <EmptyState
                  title="No saved items found"
                  message="Try a different phrase or remove a filter."
                />
              )
            }
          />
        ) : activeView === 'map' ? (
          <>
            {titleBlock}
            <SavedItemsMap
              selection={mapSelection}
              itemsById={itemsById}
              effectiveById={effectiveById}
              onOpenItem={openItem}
            />
          </>
        ) : (
          <SavedItemGrid
            items={filteredItems}
            effectiveById={effectiveById}
            collectionNamesById={collectionNamesById}
            onPressItem={(item) => openItem(item.id)}
            header={titleBlock}
            refreshing={loading}
            onRefresh={() => void refresh()}
            empty={
              loading ? undefined : (
                <EmptyState
                  title="Nothing here yet"
                  message="Add saved items or share something into this collection."
                />
              )
            }
          />
        )}
        <BottomSearchBar
          placeholder={`Search ${collection?.name ?? 'this collection'}`}
          active={showingResults}
          onSubmit={(query) => runSearch(query, 'collection')}
          onClear={() => {
            search.clear();
            setSearchScope('collection');
          }}
          onAction={() => setMenuVisible(true)}
        />
      </SafeAreaView>
      <ActionMenu
        visible={menuVisible}
        options={[
          {
            label: 'Save new item here',
            onPress: () =>
              router.push({
                pathname: '/modals/add-item',
                params: { collectionId: collectionId ?? '' },
              }),
          },
          {
            label: 'Add existing item',
            onPress: () =>
              router.push({
                pathname: '/modals/add-to-collection',
                params: { collectionId: collectionId ?? '' },
              }),
          },
          {
            label: 'Edit collection',
            onPress: () =>
              router.push({
                pathname: '/modals/new-collection',
                params: { editCollectionId: collectionId ?? '' },
              }),
          },
        ]}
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
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  titleBlock: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
});
