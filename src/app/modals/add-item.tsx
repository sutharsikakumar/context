/**
 * Add item sheet — the in-app upload surface for every source type the
 * SavedItem architecture supports: pasted links, photos & screenshots
 * (multi-select), arbitrary files, and typed notes. Each choice funnels into
 * the same share-ingestion boundary (`saveSharedItem`) the native share
 * extension will use later, so saving stays original-content-first and never
 * waits on AI.
 *
 * Accepts an optional `collectionId` param: items added from inside a
 * collection are saved straight into it.
 */

import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useSaveSharedItem } from '@/hooks/saved-items/useSaveSharedItem';
import { useTheme } from '@/hooks/use-theme';
import {
  sharedItemInputFromLink,
  sharedItemInputFromPickedDocument,
  sharedItemInputFromPickedMedia,
  sharedItemInputFromText,
} from '@/services/saved-items/uploadInputs';
import type { SharedItemInput } from '@/types/saved-item';

type Mode = 'menu' | 'link' | 'text';

export default function AddItemModal() {
  const router = useRouter();
  const theme = useTheme();
  const { collectionId } = useLocalSearchParams<{ collectionId?: string }>();
  const { save, retry, canRetry, pending, error } = useSaveSharedItem();

  const [mode, setMode] = useState<Mode>('menu');
  const [linkText, setLinkText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [invalidLink, setInvalidLink] = useState(false);
  const [saving, setSaving] = useState(false);

  const targetCollectionId = collectionId || undefined;

  const saveAll = useCallback(
    async (inputs: SharedItemInput[]) => {
      setSaving(true);
      try {
        let allSaved = true;
        for (const input of inputs) {
          const saved = await save({ ...input, selectedCollectionId: targetCollectionId });
          if (!saved) allSaved = false;
        }
        // Stay open on failure so the retry affordance is visible.
        if (allSaved) router.back();
      } finally {
        setSaving(false);
      }
    },
    [save, targetCollectionId, router],
  );

  const pickMedia = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      quality: 0.85,
    });
    if (picked.canceled || picked.assets.length === 0) return;
    await saveAll(picked.assets.map(sharedItemInputFromPickedMedia));
  }, [saveAll]);

  const pickDocuments = useCallback(async () => {
    const picked = await DocumentPicker.getDocumentAsync({ multiple: true });
    if (picked.canceled || !picked.assets || picked.assets.length === 0) return;
    await saveAll(picked.assets.map(sharedItemInputFromPickedDocument));
  }, [saveAll]);

  const submitLink = useCallback(async () => {
    const input = sharedItemInputFromLink(linkText, noteText);
    if (!input) {
      setInvalidLink(true);
      return;
    }
    setInvalidLink(false);
    await saveAll([input]);
  }, [linkText, noteText, saveAll]);

  const submitText = useCallback(async () => {
    const input = sharedItemInputFromText(bodyText, noteText);
    if (!input) return;
    await saveAll([input]);
  }, [bodyText, noteText, saveAll]);

  const busy = saving || pending;

  const menuRow = (label: string, hint: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={[styles.row, { backgroundColor: theme.backgroundElement, opacity: busy ? 0.5 : 1 }]}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {hint}
      </ThemedText>
    </Pressable>
  );

  const noteField = (
    <View style={styles.field}>
      <ThemedText type="small" themeColor="textSecondary">
        Note (optional)
      </ThemedText>
      <TextInput
        value={noteText}
        onChangeText={setNoteText}
        placeholder="Why are you saving this?"
        placeholderTextColor={theme.textSecondary}
        style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
      />
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.content}>
          <ThemedText type="subtitle">
            {mode === 'link' ? 'Save a link' : mode === 'text' ? 'Write a note' : 'Add item'}
          </ThemedText>

          {mode === 'menu' ? (
            <View style={styles.rows}>
              {menuRow('Photos & screenshots', 'Pick one or more from your library', () =>
                void pickMedia(),
              )}
              {menuRow('Files', 'PDFs, documents, anything', () => void pickDocuments())}
              {menuRow('Link', 'Paste or type a URL', () => setMode('link'))}
              {menuRow('Text', 'Save a thought or a snippet', () => setMode('text'))}
            </View>
          ) : null}

          {mode === 'link' ? (
            <>
              <View style={styles.field}>
                <ThemedText type="small" themeColor="textSecondary">
                  Link
                </ThemedText>
                <TextInput
                  value={linkText}
                  onChangeText={(value) => {
                    setLinkText(value);
                    setInvalidLink(false);
                  }}
                  placeholder="https://…"
                  placeholderTextColor={theme.textSecondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  autoFocus
                  style={[
                    styles.input,
                    { backgroundColor: theme.backgroundElement, color: theme.text },
                  ]}
                />
                {invalidLink ? (
                  <ThemedText type="small" style={styles.error}>
                    That doesn&apos;t look like a link.
                  </ThemedText>
                ) : null}
              </View>
              {noteField}
            </>
          ) : null}

          {mode === 'text' ? (
            <>
              <View style={styles.field}>
                <ThemedText type="small" themeColor="textSecondary">
                  Text
                </ThemedText>
                <TextInput
                  value={bodyText}
                  onChangeText={setBodyText}
                  placeholder="Write anything"
                  placeholderTextColor={theme.textSecondary}
                  multiline
                  autoFocus
                  style={[
                    styles.input,
                    styles.multiline,
                    { backgroundColor: theme.backgroundElement, color: theme.text },
                  ]}
                />
              </View>
              {noteField}
            </>
          ) : null}

          {error ? (
            <View style={styles.errorBlock}>
              <ThemedText type="small" style={styles.error}>
                Couldn&apos;t save that item.
              </ThemedText>
              {canRetry ? (
                <Pressable accessibilityRole="button" onPress={() => void retry()} hitSlop={8}>
                  <ThemedText type="smallBold">Retry</ThemedText>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => (mode === 'menu' ? router.back() : setMode('menu'))}>
              <ThemedText themeColor="textSecondary">
                {mode === 'menu' ? 'Cancel' : 'Back'}
              </ThemedText>
            </Pressable>
            {mode !== 'menu' ? (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void (mode === 'link' ? submitLink() : submitText())}
                style={[styles.saveButton, { backgroundColor: theme.text, opacity: busy ? 0.4 : 1 }]}>
                {busy ? (
                  <ActivityIndicator size="small" color={theme.background} />
                ) : (
                  <ThemedText type="smallBold" style={{ color: theme.background }}>
                    Save
                  </ThemedText>
                )}
              </Pressable>
            ) : busy ? (
              <ActivityIndicator size="small" color={theme.textSecondary} />
            ) : null}
          </View>
        </View>
      </SafeAreaView>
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
  content: {
    padding: Spacing.four,
    gap: Spacing.four,
  },
  rows: {
    gap: Spacing.two,
  },
  row: {
    borderRadius: 14,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    gap: 2,
  },
  field: {
    gap: Spacing.two,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    fontSize: 16,
  },
  multiline: {
    minHeight: 120,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Spacing.four,
  },
  saveButton: {
    paddingHorizontal: Spacing.four,
    paddingVertical: 10,
    borderRadius: 999,
    minWidth: 72,
    alignItems: 'center',
  },
  error: {
    color: '#e5484d',
  },
  errorBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
