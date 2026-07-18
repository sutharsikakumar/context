/**
 * Renders the ORIGINAL saved content — the visually dominant element of every
 * card and detail screen. Never an AI-generated replacement:
 *   image/video → the original image / stored preview
 *   url         → original thumbnail or a calm link preview with the real URL
 *   document    → document mark + original filename
 *   text        → the original text, line breaks preserved
 *   location    → the original location source line
 */

import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { resolveAssetUrl } from '@/services/saved-items/savedItemsService';
import type { SavedItem } from '@/types/saved-item';

function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

/** Resolves a displayable URL for the item's image-like original, if any. */
function useOriginalImageUrl(item: SavedItem): string | undefined {
  const path =
    item.originalThumbnailPath ??
    (item.sourceType === 'image' ? (item.originalAssetPath ?? item.originalUrl) : undefined);
  // Local file URIs (optimistic cards) and remote URLs render directly;
  // only private-bucket storage paths need an async signed URL.
  const isDirect =
    path !== undefined &&
    (path.startsWith('file://') || path.startsWith('http://') || path.startsWith('https://'));

  const [signed, setSigned] = useState<{ path: string; url?: string } | null>(null);
  useEffect(() => {
    if (!path || isDirect) return;
    let cancelled = false;
    void resolveAssetUrl(path).then((resolved) => {
      if (!cancelled) setSigned({ path, url: resolved });
    });
    return () => {
      cancelled = true;
    };
  }, [path, isDirect]);

  if (!path) return undefined;
  if (isDirect) return path;
  return signed?.path === path ? signed.url : undefined;
}

export function SavedItemOriginalPreview({
  item,
  compact,
}: {
  item: SavedItem;
  /** Compact = card grid; full = detail screen. */
  compact?: boolean;
}) {
  const theme = useTheme();
  const imageUrl = useOriginalImageUrl(item);
  const host = hostOf(item.originalUrl);

  if (imageUrl) {
    return (
      <View style={styles.imageWrap}>
        <Image
          source={{ uri: imageUrl }}
          style={compact ? styles.imageCompact : styles.imageFull}
          contentFit="cover"
          accessibilityLabel={item.originalFilename ?? 'Saved image'}
          transition={100}
        />
      </View>
    );
  }

  if (item.sourceType === 'text' || (!item.originalUrl && item.originalSharedText)) {
    return (
      <View style={[styles.textWrap, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText numberOfLines={compact ? 6 : undefined}>
          {item.originalSharedText ?? ''}
        </ThemedText>
      </View>
    );
  }

  if (item.sourceType === 'document') {
    return (
      <View style={[styles.textWrap, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="smallBold">
          {item.originalFilename ?? 'Document'}
        </ThemedText>
        {host ? (
          <ThemedText type="small" themeColor="textSecondary">
            {host}
          </ThemedText>
        ) : null}
      </View>
    );
  }

  if (item.sourceType === 'location') {
    return (
      <View style={[styles.textWrap, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="smallBold">
          {item.originalSharedText ?? 'Saved location'}
        </ThemedText>
        {host ? (
          <ThemedText type="small" themeColor="textSecondary">
            {host}
          </ThemedText>
        ) : null}
      </View>
    );
  }

  // URL / video without a stored preview: calm link block, original URL kept.
  return (
    <View style={[styles.textWrap, { backgroundColor: theme.backgroundElement }]}>
      {item.originalSharedText ? (
        <ThemedText numberOfLines={compact ? 3 : undefined}>
          {item.originalSharedText}
        </ThemedText>
      ) : null}
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {host ?? item.originalUrl ?? ''}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  imageWrap: {
    borderRadius: 14,
    overflow: 'hidden',
  },
  imageCompact: {
    width: '100%',
    aspectRatio: 4 / 5,
  },
  imageFull: {
    width: '100%',
    aspectRatio: 3 / 4,
  },
  textWrap: {
    borderRadius: 14,
    padding: Spacing.three,
    gap: Spacing.one,
  },
});
