/**
 * Correction sheet ("Fix details"). Every action writes a UserCorrection —
 * a first-class override record. The original source and the model annotation
 * are never rewritten; effective metadata resolves corrections first.
 */

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useLibrary } from '@/hooks/library/library-context';
import { useSavedItem } from '@/hooks/saved-items/useSavedItem';
import { useTheme } from '@/hooks/use-theme';
import { addCorrection } from '@/services/annotations/annotationsService';
import type { IntentType, SavedItemPrimaryType } from '@/types/annotation';

const TYPES: SavedItemPrimaryType[] = [
  'event', 'food', 'place', 'product', 'reading', 'idea', 'person', 'travel', 'other',
];

const INTENTS: IntentType[] = [
  'visit', 'attend', 'buy', 'read', 'research', 'try',
  'share_with_someone', 'visual_inspiration', 'reference',
];

type Panel = 'type' | 'location' | 'date' | 'intent' | null;

export default function EditItemMetadataModal() {
  const router = useRouter();
  const theme = useTheme();
  const library = useLibrary();
  const { itemId } = useLocalSearchParams<{ itemId: string }>();
  const { item, effective } = useSavedItem(itemId);

  const [panel, setPanel] = useState<Panel>(null);
  const [locationName, setLocationName] = useState('');
  const [locationCity, setLocationCity] = useState('');
  const [dateText, setDateText] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  if (!item) return <ThemedView style={styles.container} />;

  const submit = async (
    type: 'type' | 'location' | 'date' | 'intent' | 'duplicate',
    value: unknown,
    original: unknown,
    message: string,
  ) => {
    setSaving(true);
    try {
      await addCorrection(item.id, type, value, original);
      await library.refreshMetadata();
      setConfirmation(message);
      setPanel(null);
    } finally {
      setSaving(false);
    }
  };

  const optionStyle = { backgroundColor: theme.backgroundElement };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <ThemedText type="subtitle">Fix details</ThemedText>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <ThemedText themeColor="textSecondary">Done</ThemedText>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          {confirmation ? (
            <ThemedText type="small" themeColor="textSecondary">
              {confirmation}
            </ThemedText>
          ) : null}

          <Pressable style={[styles.row, optionStyle]} onPress={() => setPanel(panel === 'type' ? null : 'type')}>
            <ThemedText type="small">Wrong type</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {effective.primaryType ?? 'none'}
            </ThemedText>
          </Pressable>
          {panel === 'type' ? (
            <View style={styles.panel}>
              {TYPES.map((t) => (
                <Pressable
                  key={t}
                  disabled={saving}
                  onPress={() =>
                    void submit('type', { primaryType: t }, effective.primaryType, 'Type updated.')
                  }
                  style={[styles.chip, optionStyle]}>
                  <ThemedText type="small">{t}</ThemedText>
                </Pressable>
              ))}
            </View>
          ) : null}

          <Pressable
            style={[styles.row, optionStyle]}
            onPress={() => setPanel(panel === 'location' ? null : 'location')}>
            <ThemedText type="small">Wrong location</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
              {effective.location?.city ?? effective.location?.name ?? 'none'}
            </ThemedText>
          </Pressable>
          {panel === 'location' ? (
            <View style={styles.panel}>
              <TextInput
                value={locationName}
                onChangeText={setLocationName}
                placeholder="Place name"
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, optionStyle, { color: theme.text }]}
              />
              <TextInput
                value={locationCity}
                onChangeText={setLocationCity}
                placeholder="City"
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, optionStyle, { color: theme.text }]}
              />
              <Pressable
                disabled={saving || (!locationName.trim() && !locationCity.trim())}
                onPress={() =>
                  void submit(
                    'location',
                    {
                      name: locationName.trim() || undefined,
                      city: locationCity.trim() || undefined,
                    },
                    effective.location,
                    'Location updated.',
                  )
                }
                style={[styles.chip, { backgroundColor: theme.text }]}>
                <ThemedText type="small" style={{ color: theme.background }}>
                  Save location
                </ThemedText>
              </Pressable>
            </View>
          ) : null}

          <Pressable
            style={[styles.row, optionStyle]}
            onPress={() => setPanel(panel === 'date' ? null : 'date')}>
            <ThemedText type="small">Wrong date</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {effective.eventTime?.start?.slice(0, 10) ?? 'none'}
            </ThemedText>
          </Pressable>
          {panel === 'date' ? (
            <View style={styles.panel}>
              <TextInput
                value={dateText}
                onChangeText={setDateText}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                style={[styles.input, optionStyle, { color: theme.text }]}
              />
              <Pressable
                disabled={saving || !/^\d{4}-\d{2}-\d{2}$/.test(dateText.trim())}
                onPress={() =>
                  void submit(
                    'date',
                    { start: `${dateText.trim()}T00:00:00Z` },
                    effective.eventTime,
                    'Date updated.',
                  )
                }
                style={[styles.chip, { backgroundColor: theme.text }]}>
                <ThemedText type="small" style={{ color: theme.background }}>
                  Save date
                </ThemedText>
              </Pressable>
            </View>
          ) : null}

          <Pressable
            style={[styles.row, optionStyle]}
            onPress={() => setPanel(panel === 'intent' ? null : 'intent')}>
            <ThemedText type="small">Saved for a different reason</ThemedText>
          </Pressable>
          {panel === 'intent' ? (
            <View style={styles.panel}>
              {INTENTS.map((intent) => (
                <Pressable
                  key={intent}
                  disabled={saving}
                  onPress={() =>
                    void submit('intent', { intent }, undefined, 'Thanks — noted.')
                  }
                  style={[styles.chip, optionStyle]}>
                  <ThemedText type="small">{intent.replaceAll('_', ' ')}</ThemedText>
                </Pressable>
              ))}
            </View>
          ) : null}

          <Pressable
            style={[styles.row, optionStyle]}
            disabled={saving}
            onPress={() => void submit('duplicate', {}, undefined, 'Marked as duplicate.')}>
            <ThemedText type="small">Duplicate item</ThemedText>
          </Pressable>

          <ThemedText type="small" themeColor="textSecondary">
            Corrections only change how this item is organized — the original is
            never modified.
          </ThemedText>
        </ScrollView>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.four,
  },
  content: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.six,
    gap: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.three,
    gap: Spacing.three,
  },
  panel: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 8,
    borderRadius: 999,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    fontSize: 15,
    minWidth: 160,
    flexGrow: 1,
  },
});
