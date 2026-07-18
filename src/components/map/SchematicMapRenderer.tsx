/**
 * Default dependency-free map renderer: projects coordinates onto a calm
 * gridded surface, grid-clusters nearby points, and distinguishes event /
 * food / place markers by color. Not a street map — a placeholder renderer
 * behind the vendor-neutral MapRenderer interface.
 */

import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import type { MapRendererProps } from '@/components/map/MapProvider';
import { useTheme } from '@/hooks/use-theme';
import {
  clusterMapPoints,
  computeBounds,
} from '@/services/map/mapPoints';
import type { SavedItemPrimaryType } from '@/types/annotation';

const MARKER_COLORS: Partial<Record<SavedItemPrimaryType, string>> = {
  event: '#B45309',
  food: '#B91C1C',
  place: '#1D4ED8',
  travel: '#0F766E',
};

function markerColor(type: SavedItemPrimaryType | undefined): string {
  return (type && MARKER_COLORS[type]) ?? '#52525B';
}

export function SchematicMapRenderer({ points, selectedId, onSelectPoint }: MapRendererProps) {
  const theme = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });

  const bounds = useMemo(() => computeBounds(points), [points]);
  const clusters = useMemo(() => {
    const span = Math.max(bounds.maxLat - bounds.minLat, bounds.maxLng - bounds.minLng);
    return clusterMapPoints(points, span / 12);
  }, [points, bounds]);

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize({ width, height });
  };

  const project = (latitude: number, longitude: number) => {
    const x =
      ((longitude - bounds.minLng) / (bounds.maxLng - bounds.minLng || 1)) * size.width;
    const y =
      (1 - (latitude - bounds.minLat) / (bounds.maxLat - bounds.minLat || 1)) * size.height;
    return { x, y };
  };

  return (
    <View
      onLayout={onLayout}
      style={[styles.surface, { backgroundColor: theme.backgroundElement }]}>
      {/* Subtle grid to suggest a map surface. */}
      {[0.25, 0.5, 0.75].map((fraction) => (
        <View
          key={`h${fraction}`}
          style={[
            styles.gridLineH,
            { top: `${fraction * 100}%`, backgroundColor: theme.backgroundSelected },
          ]}
        />
      ))}
      {[0.25, 0.5, 0.75].map((fraction) => (
        <View
          key={`v${fraction}`}
          style={[
            styles.gridLineV,
            { left: `${fraction * 100}%`, backgroundColor: theme.backgroundSelected },
          ]}
        />
      ))}

      {size.width > 0 &&
        clusters.map((cluster) => {
          const { x, y } = project(cluster.latitude, cluster.longitude);
          const isCluster = cluster.points.length > 1;
          const first = cluster.points[0];
          const selected =
            selectedId !== undefined &&
            cluster.points.some((p) => p.savedItemId === selectedId);
          return (
            <Pressable
              key={cluster.id}
              accessibilityRole="button"
              accessibilityLabel={
                isCluster ? `${cluster.points.length} saved items` : (first.label ?? 'Saved item')
              }
              onPress={() => onSelectPoint(first.savedItemId)}
              style={[
                styles.marker,
                {
                  left: x - 14,
                  top: y - 14,
                  backgroundColor: markerColor(first.primaryType),
                  borderColor: selected ? theme.text : theme.background,
                },
              ]}>
              <ThemedText type="smallBold" style={styles.markerLabel}>
                {isCluster ? String(cluster.points.length) : '·'}
              </ThemedText>
            </Pressable>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    flex: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  gridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
  },
  gridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: StyleSheet.hairlineWidth,
  },
  marker: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markerLabel: {
    color: '#ffffff',
    fontSize: 12,
    lineHeight: 16,
  },
});
