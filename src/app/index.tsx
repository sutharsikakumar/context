/**
 * Memory home screen (brief §11). Composes the memory layer end to end:
 *   useMemories       — browse grid + optimistic/realtime upsert + refresh
 *   useCreateMemory   — text / url / asset-upload creates (optimistic cards)
 *   useMemoryRealtime — per non-terminal card, forwards updates to upsertCard
 *   useSearchMemories — entering a query REPLACES the grid with card results
 * Preserves the template design system (ThemedView/ThemedText/theme). One
 * memory processing never blocks the screen.
 */

import { useCallback, useMemo } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MemoryComposer } from '@/components/memory/memory-composer';
import { MemoryList } from '@/components/memory/memory-list';
import { MemorySubscription } from '@/components/memory/memory-subscription';
import { SearchBar } from '@/components/memory/search-bar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useCreateMemory } from '@/hooks/memory/useCreateMemory';
import { useMemories } from '@/hooks/memory/useMemories';
import { useSearchMemories } from '@/hooks/memory/useSearchMemories';
import type { MemoryCardDTO, SearchResultItem } from '@shared/contracts';
import { isTerminalStatus, recordAnalyticsEvent } from '@/services/memory';

export default function HomeScreen() {
  const { memories, loading, error, refresh, upsertCard } = useMemories();
  const { createText, createUrl, createUpload, pending, error: createError } = useCreateMemory();
  const search = useSearchMemories();

  // Subscribe only to non-terminal cards (ready/failed/needs_review are done).
  const nonTerminalIds = useMemo(
    () => memories.filter((m) => !isTerminalStatus(m.status)).map((m) => m.id),
    [memories],
  );

  const handleCreateText = useCallback(
    (text: string) => {
      void createText({ text })
        .then((result) => upsertCard(result.card))
        .catch(() => {
          /* surfaced via createError; list stays intact */
        });
    },
    [createText, upsertCard],
  );

  const handleCreateUrl = useCallback(
    (url: string) => {
      void createUrl({ url })
        .then((result) => upsertCard(result.card))
        .catch(() => {
          /* surfaced via createError */
        });
    },
    [createUrl, upsertCard],
  );

  const handlePickImage = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.8,
    });
    if (picked.canceled || picked.assets.length === 0) return;
    const asset = picked.assets[0];
    try {
      const result = await createUpload({
        fileUri: asset.uri,
        mimeType: asset.mimeType,
        originalFilename: asset.fileName ?? undefined,
        // Optimistic `uploading` card appears before the storage upload starts.
        onOptimisticCard: upsertCard,
      });
      upsertCard(result.card);
    } catch {
      /* upload error must not crash the list; surfaced via createError */
    }
  }, [createUpload, upsertCard]);

  const handleRetry = useCallback(() => {
    // Re-fetch current memory state (processing may have recovered server-side).
    void refresh();
  }, [refresh]);

  const handleSelectResult = useCallback((card: MemoryCardDTO) => {
    void recordAnalyticsEvent('memory_search_result_selected', { memoryId: card.id });
  }, []);

  const showingResults = search.hasSearched;
  const displayCards: MemoryCardDTO[] = showingResults
    ? (search.results as SearchResultItem[])
    : memories;

  const header = (
    <ThemedView style={styles.header}>
      <ThemedText type="subtitle">Memories</ThemedText>
      <SearchBar
        onSubmit={(q) => void search.search(q)}
        onClear={search.clear}
        loading={search.loading}
        active={showingResults}
      />
      {!showingResults ? (
        <MemoryComposer
          onSubmitText={handleCreateText}
          onSubmitUrl={handleCreateUrl}
          onPickImage={() => void handlePickImage()}
          pending={pending}
        />
      ) : null}
      {createError ? (
        <ThemedText type="small" style={styles.errorText}>
          Couldn&apos;t save that — please try again.
        </ThemedText>
      ) : null}
      {error && !showingResults ? (
        <ThemedText type="small" style={styles.errorText}>
          Couldn&apos;t load memories. Pull to refresh.
        </ThemedText>
      ) : null}
      {search.error && showingResults ? (
        <ThemedText type="small" style={styles.errorText}>
          Search failed — please try again.
        </ThemedText>
      ) : null}
    </ThemedView>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <MemoryList
          cards={displayCards}
          header={header}
          onRetryCard={handleRetry}
          onSelectCard={showingResults ? handleSelectResult : undefined}
          emptyText={
            showingResults
              ? 'No results. Try a different description.'
              : 'No memories yet. Save a note, link, or image to get started.'
          }
          refreshing={loading && !showingResults}
          onRefresh={showingResults ? undefined : refresh}
        />
      </SafeAreaView>
      {/* Headless subscriptions for in-flight memories. */}
      {nonTerminalIds.map((id) => (
        <MemorySubscription key={id} memoryId={id} onUpdate={upsertCard} />
      ))}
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
    gap: Spacing.three,
    paddingBottom: Spacing.three,
  },
  errorText: {
    color: '#e5484d',
  },
});
