/**
 * Bottom-positioned search field + black circular action button. Used on the
 * Collections screen (global scope) and collection detail (scoped).
 */

import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { BottomActionButton } from '@/components/common/BottomActionButton';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function BottomSearchBar({
  placeholder,
  onSubmit,
  onClear,
  active,
  onAction,
}: {
  placeholder: string;
  onSubmit: (query: string) => void;
  onClear: () => void;
  /** True while search results are showing. */
  active: boolean;
  onAction: () => void;
}) {
  const theme = useTheme();
  const [query, setQuery] = useState('');

  return (
    <View style={styles.bar}>
      <View style={[styles.field, { backgroundColor: theme.backgroundElement }]}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={placeholder}
          placeholderTextColor={theme.textSecondary}
          returnKeyType="search"
          onSubmitEditing={() => {
            const trimmed = query.trim();
            if (trimmed) onSubmit(trimmed);
          }}
          style={[styles.input, { color: theme.text }]}
          accessibilityLabel={placeholder}
        />
        {active || query.length > 0 ? (
          <Pressable
            hitSlop={8}
            onPress={() => {
              setQuery('');
              onClear();
            }}>
            <ThemedText type="small" themeColor="textSecondary">
              Clear
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
      <BottomActionButton onPress={onAction} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 26,
    paddingHorizontal: Spacing.three,
    height: 52,
    gap: Spacing.two,
  },
  input: {
    flex: 1,
    fontSize: 16,
  },
});
