/**
 * SavedItem detail. Order of importance: original content → original source →
 * user note → collections → detected metadata → correction controls →
 * destructive delete. AI metadata stays secondary and is omitted when absent.
 */

import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionMenu } from '@/components/common/ActionMenu';
import { EmptyState } from '@/components/common/EmptyState';
import { SavedItemOriginalPreview } from '@/components/saved-items/SavedItemOriginalPreview';
import { formatSavedDate } from '@/components/saved-items/SavedItemMetadata';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useCollectionMemberships } from '@/hooks/collections/useCollectionMemberships';
import { useDeleteSavedItem } from '@/hooks/saved-items/useDeleteSavedItem';
import { useSavedItem } from '@/hooks/saved-items/useSavedItem';
import { useTheme } from '@/hooks/use-theme';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary">
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

function MetadataRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metadataRow}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <ThemedText type="small" style={styles.metadataValue} numberOfLines={2}>
        {value}
      </ThemedText>
    </View>
  );
}

export default function SavedItemDetailScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { itemId } = useLocalSearchParams<{ itemId: string }>();
  const { item, effective, loading } = useSavedItem(itemId);
  const memberships = useCollectionMemberships(itemId);
  const { remove, pending: deleting } = useDeleteSavedItem();
  const [deleteMenuVisible, setDeleteMenuVisible] = useState(false);

  const openOriginal = () => {
    if (item?.originalUrl) {
      void WebBrowser.openBrowserAsync(item.originalUrl);
    }
  };

  if (!loading && !item) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <Pressable onPress={() => router.back()} hitSlop={8} style={styles.backButton}>
            <ThemedText>‹ Back</ThemedText>
          </Pressable>
          <EmptyState title="Item not found" message="This saved item is no longer available." />
        </SafeAreaView>
      </ThemedView>
    );
  }
  if (!item) return <ThemedView style={styles.container} />;

  const location = effective.location;
  const locationLabel = [location?.name, location?.city].filter(Boolean).join(' · ');
  const eventStart = effective.eventTime?.start;
  const eventDate = eventStart ? new Date(eventStart) : undefined;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.headerBar}>
          <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
            <ThemedText>‹ Back</ThemedText>
          </Pressable>
          <Pressable
            onPress={() =>
              router.push({
                pathname: '/modals/edit-item-metadata',
                params: { itemId: item.id },
              })
            }
            hitSlop={8}
            accessibilityRole="button">
            <ThemedText type="small" themeColor="textSecondary">
              Fix details
            </ThemedText>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.scroll}>
          {/* 1. Original content — dominant. */}
          <SavedItemOriginalPreview item={item} />

          {/* 2. Original source. */}
          {item.originalUrl ? (
            <Pressable onPress={openOriginal} accessibilityRole="link">
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {item.originalUrl}
              </ThemedText>
              <ThemedText type="smallBold">Open original source</ThemedText>
            </Pressable>
          ) : null}

          {/* 3. User note. */}
          {item.userNote ? (
            <Section title="Note">
              <ThemedText>{item.userNote}</ThemedText>
            </Section>
          ) : null}

          {/* 4. Collections. */}
          <Section title="Collections">
            {memberships.collections.length > 0 ? (
              <View style={styles.chipsWrap}>
                {memberships.collections.map((collection) => (
                  <Pressable
                    key={collection.id}
                    onLongPress={() => void memberships.remove(collection.id)}
                    onPress={() =>
                      router.push({
                        pathname: '/collections/[collectionId]',
                        params: { collectionId: collection.id },
                      })
                    }
                    style={[styles.collectionChip, { backgroundColor: theme.backgroundElement }]}>
                    <ThemedText type="small">{collection.name}</ThemedText>
                  </Pressable>
                ))}
              </View>
            ) : (
              <ThemedText type="small" themeColor="textSecondary">
                Not in any collection yet.
              </ThemedText>
            )}
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/modals/add-to-collection',
                  params: { itemId: item.id },
                })
              }
              accessibilityRole="button">
              <ThemedText type="smallBold">Add to collection</ThemedText>
            </Pressable>
            {memberships.collections.length > 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                Long-press a collection to remove this item from it.
              </ThemedText>
            ) : null}
          </Section>

          {/* 5. Detected metadata — omitted entirely when absent. */}
          {(effective.primaryType || locationLabel || eventDate || effective.topics.length > 0 ||
            item.sourceApp) && (
            <Section title="Details">
              {effective.primaryType ? (
                <MetadataRow label="Detected type" value={effective.primaryType} />
              ) : null}
              {locationLabel ? <MetadataRow label="Detected location" value={locationLabel} /> : null}
              {eventDate && !Number.isNaN(eventDate.getTime()) ? (
                <MetadataRow
                  label="Detected date"
                  value={eventDate.toLocaleDateString(undefined, {
                    weekday: 'short', month: 'short', day: 'numeric',
                  })}
                />
              ) : null}
              {effective.topics.length > 0 ? (
                <MetadataRow label="Detected topics" value={effective.topics.join(', ')} />
              ) : null}
              {item.sourceApp ? <MetadataRow label="Saved from" value={item.sourceApp} /> : null}
              <MetadataRow label="Saved" value={formatSavedDate(item.savedAt)} />
            </Section>
          )}

          {/* 7. Destructive action. */}
          <Pressable
            onPress={() => setDeleteMenuVisible(true)}
            disabled={deleting}
            accessibilityRole="button"
            style={styles.deleteButton}>
            <ThemedText type="smallBold" style={styles.deleteLabel}>
              {deleting ? 'Deleting…' : 'Delete saved item'}
            </ThemedText>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
      <ActionMenu
        visible={deleteMenuVisible}
        options={[
          {
            label: 'Delete saved item',
            destructive: true,
            onPress: () => {
              void remove(item.id).then((ok) => {
                if (ok) router.back();
              });
            },
          },
        ]}
        onDismiss={() => setDeleteMenuVisible(false)}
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
  backButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  scroll: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.six,
    gap: Spacing.four,
  },
  section: {
    gap: Spacing.two,
  },
  metadataRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  metadataValue: {
    flexShrink: 1,
    textAlign: 'right',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  collectionChip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 6,
    borderRadius: 999,
  },
  deleteButton: {
    alignItems: 'center',
    paddingVertical: Spacing.three,
  },
  deleteLabel: {
    color: '#e5484d',
  },
});
