/** Black circular action button (the "+" in the bottom bar). */

import { Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function BottomActionButton({
  onPress,
  label = '+',
  accessibilityLabel = 'Add',
}: {
  onPress: () => void;
  label?: string;
  accessibilityLabel?: string;
}) {
  const scheme = useColorScheme();
  const dark = scheme === 'dark';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={[styles.button, { backgroundColor: dark ? '#ffffff' : '#000000' }]}>
      <ThemedText
        type="subtitle"
        style={[styles.label, { color: dark ? '#000000' : '#ffffff' }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '400',
  },
});
