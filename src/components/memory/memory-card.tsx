/**
 * Presentational memory card. Renders all six visual states derived by
 * `deriveMemoryCardView` (uploading / queued / processing / ready /
 * needs_review / failed) using the existing themed design system — no new
 * design tokens. `failed` surfaces a Retry affordance; ready/needs_review are
 * pressable. A small tone dot (local literal colors, not theme tokens) hints
 * at status without redesigning the app.
 */

import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import type { MemoryCardDTO } from '@shared/contracts';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { deriveMemoryCardView, type MemoryCardView } from '@/services/memory';

/** Local status accents (component-scoped literals, not global design tokens). */
const TONE_COLOR: Record<MemoryCardView['tone'], string> = {
  neutral: '#8a8f98',
  progress: '#3c87f7',
  positive: '#2f9e44',
  attention: '#e8940c',
  error: '#e5484d',
};

export interface MemoryCardProps {
  card: MemoryCardDTO;
  /** Called when a failed card's Retry is pressed. */
  onRetry?: (card: MemoryCardDTO) => void;
  /** Called when an interactive (ready/needs_review) card is pressed. */
  onPress?: (card: MemoryCardDTO) => void;
}

function sourceLabel(card: MemoryCardDTO): string {
  if (card.sourceUrl) {
    try {
      return new URL(card.sourceUrl).hostname.replace(/^www\./, '');
    } catch {
      return card.sourceUrl;
    }
  }
  return card.sourceType.replace(/_/g, ' ');
}

export function MemoryCard({ card, onRetry, onPress }: MemoryCardProps) {
  const view = deriveMemoryCardView(card);
  const theme = useTheme();
  const tone = TONE_COLOR[view.tone];
  const pressable = view.isInteractive && !!onPress;

  const body = (
    <ThemedView type="backgroundElement" style={styles.card}>
      <View style={styles.headerRow}>
        <View style={[styles.dot, { backgroundColor: tone }]} />
        <ThemedText type="smallBold" numberOfLines={1} style={styles.title}>
          {card.title || 'Untitled memory'}
        </ThemedText>
        {view.showSpinner ? <ActivityIndicator size="small" color={tone} /> : null}
      </View>

      {card.summary ? (
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
          {card.summary}
        </ThemedText>
      ) : null}

      <View style={styles.footerRow}>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.source}>
          {sourceLabel(card)}
        </ThemedText>
        <ThemedText type="small" style={[styles.status, { color: tone }]}>
          {view.statusLabel}
        </ThemedText>
      </View>

      {view.showRetry ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onRetry?.(card)}
          style={({ pressed }) => [
            styles.retry,
            { borderColor: tone },
            pressed && styles.pressed,
          ]}>
          <ThemedText type="smallBold" style={{ color: tone }}>
            Retry
          </ThemedText>
        </Pressable>
      ) : null}
    </ThemedView>
  );

  if (!pressable) return body;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onPress?.(card)}
      style={({ pressed }) => [pressed && styles.pressed, { backgroundColor: theme.background }]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  title: {
    flex: 1,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  source: {
    flex: 1,
    textTransform: 'capitalize',
  },
  status: {
    fontWeight: '600',
  },
  retry: {
    alignSelf: 'flex-start',
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.four,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  pressed: {
    opacity: 0.7,
  },
});
