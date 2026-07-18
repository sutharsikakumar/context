/**
 * Native-feeling lightweight action sheet: a dimmed overlay with a rounded
 * option list anchored to the bottom. Cross-platform, dependency-free.
 */

import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface ActionMenuOption {
  label: string;
  destructive?: boolean;
  onPress: () => void;
}

export function ActionMenu({
  visible,
  options,
  onDismiss,
}: {
  visible: boolean;
  options: ActionMenuOption[];
  onDismiss: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <Pressable style={styles.backdrop} onPress={onDismiss}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.background, marginBottom: insets.bottom + Spacing.three },
          ]}>
          {options.map((option) => (
            <Pressable
              key={option.label}
              accessibilityRole="button"
              onPress={() => {
                onDismiss();
                option.onPress();
              }}
              style={[styles.option, { borderColor: theme.backgroundElement }]}>
              <ThemedText style={option.destructive ? styles.destructive : undefined}>
                {option.label}
              </ThemedText>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" onPress={onDismiss} style={styles.option}>
            <ThemedText themeColor="textSecondary">Cancel</ThemedText>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'flex-end',
  },
  sheet: {
    marginHorizontal: Spacing.three,
    borderRadius: 16,
    overflow: 'hidden',
  },
  option: {
    paddingVertical: Spacing.three,
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  destructive: {
    color: '#e5484d',
  },
});
