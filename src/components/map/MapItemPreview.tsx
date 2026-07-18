/** Bottom preview card for a selected marker — shows the original item. */

import { Pressable, StyleSheet, View } from 'react-native';

import { SavedItemMetadata } from '@/components/saved-items/SavedItemMetadata';
import { SavedItemOriginalPreview } from '@/components/saved-items/SavedItemOriginalPreview';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import type { SavedItem } from '@/types/saved-item';

export function MapItemPreview({
  item,
  effective,
  onOpen,
  onDismiss,
}: {
  item: SavedItem;
  effective?: EffectiveMetadata;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.background, borderColor: theme.backgroundSelected },
      ]}>
      <View style={styles.header}>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {effective?.location?.name ?? effective?.location?.city ?? 'Saved item'}
        </ThemedText>
        <Pressable onPress={onDismiss} hitSlop={8}>
          <ThemedText type="small" themeColor="textSecondary">
            Close
          </ThemedText>
        </Pressable>
      </View>
      <Pressable onPress={onOpen} accessibilityRole="button">
        <SavedItemOriginalPreview item={item} compact />
        <View style={styles.meta}>
          <SavedItemMetadata item={item} effective={effective} />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    bottom: Spacing.three,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  meta: {
    paddingTop: Spacing.two,
  },
});
