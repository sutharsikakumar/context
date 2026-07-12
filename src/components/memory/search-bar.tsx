/**
 * Search bar (brief §11 "Search bar"): a text input whose submit runs a search
 * that replaces the card grid — NOT a chat thread. Holds its own draft text and
 * calls `onSubmit`/`onClear`; the screen decides how results replace the grid.
 */

import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface SearchBarProps {
  onSubmit: (query: string) => void;
  onClear: () => void;
  loading?: boolean;
  /** True when results are being shown (enables the Clear affordance). */
  active?: boolean;
  placeholder?: string;
}

export function SearchBar({
  onSubmit,
  onClear,
  loading = false,
  active = false,
  placeholder = 'Search your memories…',
}: SearchBarProps) {
  const theme = useTheme();
  const [text, setText] = useState('');

  const submit = () => {
    const trimmed = text.trim();
    if (trimmed) onSubmit(trimmed);
  };

  const clear = () => {
    setText('');
    onClear();
  };

  return (
    <ThemedView type="backgroundElement" style={styles.container}>
      <TextInput
        value={text}
        onChangeText={setText}
        onSubmitEditing={submit}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.input, { color: theme.text }]}
      />
      {loading ? <ActivityIndicator size="small" color={theme.textSecondary} /> : null}
      {active || text.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={clear} style={styles.action}>
          <ThemedText type="small" themeColor="textSecondary">
            Clear
          </ThemedText>
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" onPress={submit} style={styles.action}>
          <ThemedText type="small" style={{ color: '#3c87f7' }}>
            Search
          </ThemedText>
        </Pressable>
      )}
      <View />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.four,
  },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: Spacing.one,
  },
  action: {
    paddingHorizontal: Spacing.one,
  },
});
