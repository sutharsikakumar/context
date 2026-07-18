/**
 * Vendor-neutral map abstraction. The data model and screens depend only on
 * this interface; the concrete renderer is injected via context. The default
 * renderer is the dependency-free schematic map (SchematicMapRenderer) —
 * swapping in react-native-maps / expo-maps later means providing a different
 * `MapRendererComponent` here and touching nothing else.
 */

import { createContext, useContext, type ComponentType, type ReactNode } from 'react';

import { SchematicMapRenderer } from '@/components/map/SchematicMapRenderer';
import type { SavedItemMapPoint } from '@/services/map/mapPoints';

export interface MapRendererProps {
  points: SavedItemMapPoint[];
  selectedId?: string;
  onSelectPoint: (savedItemId: string) => void;
}

export type MapRendererComponent = ComponentType<MapRendererProps>;

const MapRendererContext = createContext<MapRendererComponent>(SchematicMapRenderer);

export function MapProvider({
  renderer,
  children,
}: {
  renderer?: MapRendererComponent;
  children: ReactNode;
}) {
  return (
    <MapRendererContext.Provider value={renderer ?? SchematicMapRenderer}>
      {children}
    </MapRendererContext.Provider>
  );
}

export function useMapRenderer(): MapRendererComponent {
  return useContext(MapRendererContext);
}
