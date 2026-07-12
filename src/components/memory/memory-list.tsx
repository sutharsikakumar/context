/**
 * Memory card grid/list. A single FlatList so it scrolls independently and
 * never nests inside another scroller. Accepts a header (search bar + composer)
 * and a pull-to-refresh handler. Renders each card via `MemoryCard`; one
 * in-flight memory never blocks the whole screen.
 */

import { type ReactElement } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import type { MemoryCardDTO } from '@shared/contracts';
import { MemoryCard } from '@/components/memory/memory-card';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface MemoryListProps {
  cards: MemoryCardDTO[];
  onRetryCard?: (card: MemoryCardDTO) => void;
  onSelectCard?: (card: MemoryCardDTO) => void;
  header?: ReactElement | null;
  emptyText?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
}

export function MemoryList({
  cards,
  onRetryCard,
  onSelectCard,
  header,
  emptyText = 'No memories yet. Save a note, link, or image to get started.',
  refreshing = false,
  onRefresh,
}: MemoryListProps) {
  const theme = useTheme();
  return (
    <FlatList
      data={cards}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => (
        <MemoryCard card={item} onRetry={onRetryCard} onPress={onSelectCard} />
      )}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <View style={styles.empty}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
            {emptyText}
          </ThemedText>
        </View>
      }
      contentContainerStyle={styles.content}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
      style={{ backgroundColor: theme.background }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.text} />
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.two,
    flexGrow: 1,
  },
  separator: {
    height: Spacing.two,
  },
  empty: {
    padding: Spacing.four,
    alignItems: 'center',
  },
  emptyText: {
    textAlign: 'center',
  },
});
