/** Cards / Map segmented toggle. The chosen view persists per collection. */

import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import type { CollectionView } from '@/types/collection';

export function CollectionViewToggle({
  view,
  onChange,
}: {
  view: CollectionView;
  onChange: (view: CollectionView) => void;
}) {
  const theme = useTheme();
  const options: CollectionView[] = ['cards', 'map'];
  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundElement }]}>
      {options.map((option) => {
        const active = option === view;
        return (
          <Pressable
            key={option}
            onPress={() => onChange(option)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[
              styles.segment,
              active && { backgroundColor: theme.background },
            ]}>
            <ThemedText type="small" themeColor={active ? 'text' : 'textSecondary'}>
              {option === 'cards' ? 'Cards' : 'Map'}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 2,
  },
  segment: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
  },
});
