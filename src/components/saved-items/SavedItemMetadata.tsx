/**
 * Muted secondary metadata line(s) under an original preview:
 *   "Instagram · Just now"                 (always available)
 *   "Food to try · Durham"                 (appears when annotations arrive)
 * Absent metadata is simply omitted — no placeholders, no status language.
 */

import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import type { SavedItem } from '@/types/saved-item';

export function formatSavedDate(savedAt: string, now: Date = new Date()): string {
  const saved = new Date(savedAt);
  const diffMs = now.getTime() - saved.getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return saved.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function SavedItemMetadata({
  item,
  effective,
  collectionNames,
}: {
  item: SavedItem;
  effective?: EffectiveMetadata;
  collectionNames?: string[];
}) {
  const sourceLine = [item.sourceApp, formatSavedDate(item.savedAt)]
    .filter(Boolean)
    .join(' · ');

  const detectedParts: string[] = [];
  if (collectionNames?.length) detectedParts.push(collectionNames[0]);
  const city = effective?.location?.city ?? effective?.location?.name;
  if (city) detectedParts.push(city);
  const eventStart = effective?.eventTime?.start;
  if (eventStart) {
    const date = new Date(eventStart);
    if (!Number.isNaN(date.getTime())) {
      detectedParts.push(date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    }
  }

  return (
    <View style={styles.container}>
      {sourceLine ? (
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {sourceLine}
        </ThemedText>
      ) : null}
      {detectedParts.length > 0 ? (
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {detectedParts.join(' · ')}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 1,
  },
});
