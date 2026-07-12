/**
 * Minimal capture composer (brief §11 upload flow): a text-note field, a URL
 * field, and an image-pick button. Owns its draft inputs and delegates the
 * actual create/upload to the screen via callbacks, so all service wiring stays
 * in one place. Never blocks — submitting clears the field optimistically.
 */

import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface MemoryComposerProps {
  onSubmitText: (text: string) => void;
  onSubmitUrl: (url: string) => void;
  onPickImage: () => void;
  pending?: boolean;
}

export function MemoryComposer({
  onSubmitText,
  onSubmitUrl,
  onPickImage,
  pending = false,
}: MemoryComposerProps) {
  const theme = useTheme();
  const [note, setNote] = useState('');
  const [url, setUrl] = useState('');

  const submitNote = () => {
    const trimmed = note.trim();
    if (!trimmed) return;
    setNote('');
    onSubmitText(trimmed);
  };

  const submitUrl = () => {
    const trimmed = url.trim();
    if (!trimmed) return;
    setUrl('');
    onSubmitUrl(trimmed);
  };

  return (
    <ThemedView type="backgroundElement" style={styles.container}>
      <View style={styles.row}>
        <TextInput
          value={note}
          onChangeText={setNote}
          onSubmitEditing={submitNote}
          placeholder="Add a note…"
          placeholderTextColor={theme.textSecondary}
          returnKeyType="done"
          multiline={false}
          style={[styles.input, { color: theme.text }]}
        />
        <ComposerButton label="Save" onPress={submitNote} disabled={pending} />
      </View>

      <View style={styles.row}>
        <TextInput
          value={url}
          onChangeText={setUrl}
          onSubmitEditing={submitUrl}
          placeholder="Paste a link…"
          placeholderTextColor={theme.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="done"
          style={[styles.input, { color: theme.text }]}
        />
        <ComposerButton label="Add" onPress={submitUrl} disabled={pending} />
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={onPickImage}
        disabled={pending}
        style={({ pressed }) => [
          styles.imageButton,
          { borderColor: theme.textSecondary },
          pressed && styles.pressed,
          pending && styles.disabled,
        ]}>
        <ThemedText type="smallBold" themeColor="textSecondary">
          {pending ? 'Working…' : 'Pick image or video'}
        </ThemedText>
      </Pressable>
    </ThemedView>
  );
}

function ComposerButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}>
      <ThemedText type="smallBold" style={{ color: '#3c87f7' }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: Spacing.two,
  },
  button: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  imageButton: {
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: Spacing.four,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderStyle: 'dashed',
  },
  pressed: {
    opacity: 0.7,
  },
  disabled: {
    opacity: 0.4,
  },
});
