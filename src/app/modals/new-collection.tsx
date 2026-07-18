/**
 * New collection sheet (also edits an existing collection when
 * `editCollectionId` is supplied). Manual collections work with no AI and no
 * smart-rule setup: name, optional description, default view, create.
 */

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CollectionViewToggle } from '@/components/collections/CollectionViewToggle';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useCreateCollection } from '@/hooks/collections/useCreateCollection';
import { useLibrary } from '@/hooks/library/library-context';
import { updateCollection } from '@/services/collections/collectionsService';
import { useTheme } from '@/hooks/use-theme';
import type { CollectionView } from '@/types/collection';

export default function NewCollectionModal() {
  const router = useRouter();
  const theme = useTheme();
  const library = useLibrary();
  const { editCollectionId } = useLocalSearchParams<{ editCollectionId?: string }>();
  const editing = useMemo(
    () => library.collections.find((c) => c.id === editCollectionId),
    [library.collections, editCollectionId],
  );

  const [name, setName] = useState(editing?.name ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [view, setView] = useState<CollectionView>(editing?.defaultView ?? 'cards');
  const { create, pending, error } = useCreateCollection();
  const [saving, setSaving] = useState(false);

  const canSubmit = name.trim().length > 0 && !pending && !saving;

  const submit = async () => {
    if (!canSubmit) return;
    if (editing) {
      setSaving(true);
      try {
        await updateCollection(editing.id, {
          name,
          description,
          defaultView: view,
        });
        await library.refresh();
        router.back();
      } finally {
        setSaving(false);
      }
      return;
    }
    const created = await create({ name, description: description || undefined, defaultView: view });
    if (created) router.back();
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.content}>
          <ThemedText type="subtitle">
            {editing ? 'Edit collection' : 'New collection'}
          </ThemedText>

          <View style={styles.field}>
            <ThemedText type="small" themeColor="textSecondary">
              Name
            </ThemedText>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Collection name"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.input,
                { backgroundColor: theme.backgroundElement, color: theme.text },
              ]}
              autoFocus
            />
          </View>

          <View style={styles.field}>
            <ThemedText type="small" themeColor="textSecondary">
              Description (optional)
            </ThemedText>
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="What goes here?"
              placeholderTextColor={theme.textSecondary}
              style={[
                styles.input,
                { backgroundColor: theme.backgroundElement, color: theme.text },
              ]}
            />
          </View>

          <View style={styles.field}>
            <ThemedText type="small" themeColor="textSecondary">
              Default view
            </ThemedText>
            <CollectionViewToggle view={view} onChange={setView} />
          </View>

          {error ? (
            <ThemedText type="small" style={styles.error}>
              Couldn&apos;t save the collection — please try again.
            </ThemedText>
          ) : null}

          <View style={styles.actions}>
            <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={8}>
              <ThemedText themeColor="textSecondary">Cancel</ThemedText>
            </Pressable>
            <Pressable
              onPress={() => void submit()}
              disabled={!canSubmit}
              accessibilityRole="button"
              style={[
                styles.createButton,
                { backgroundColor: theme.text, opacity: canSubmit ? 1 : 0.4 },
              ]}>
              <ThemedText type="smallBold" style={{ color: theme.background }}>
                {editing ? 'Save' : 'Create'}
              </ThemedText>
            </Pressable>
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
  field: {
    gap: Spacing.two,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    fontSize: 16,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Spacing.four,
  },
  createButton: {
    paddingHorizontal: Spacing.four,
    paddingVertical: 10,
    borderRadius: 999,
  },
  error: {
    color: '#e5484d',
  },
});
