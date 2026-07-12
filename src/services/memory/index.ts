/**
 * Public surface of the memory service layer (brief §11 / state §7.6).
 */

export {
  createTextMemory,
  createUrlMemory,
  uploadAssetAndCreateMemory,
  getMemory,
  listMemories,
  searchMemories,
  submitMemoryFeedback,
} from './memories';
export { subscribeToMemory } from './realtime';
export type { SubscribeOptions, MemoryUpdateCallback } from './realtime';

export { MemoryApiError } from './client';
export { recordAnalyticsEvent, ANALYTICS_EVENTS } from './analytics';
export type { AnalyticsEvent, AnalyticsPayload } from './analytics';

export { selectMapMemories } from './map';
export type { MapMemoryPoint } from './map';

export {
  memoryRowToCardDTO,
  optimisticCardDTO,
  type OptimisticCardInput,
} from './transforms';
export {
  deriveMemoryCardView,
  deriveCardVisualState,
  type MemoryCardView,
  type CardVisualState,
} from './card-view';

export {
  isTerminalStatus,
  TERMINAL_STATUSES,
  IN_FLIGHT_STATUSES,
  DEFAULT_POLLING_CONFIG,
} from './polling';

export {
  detectUrlSourceType,
  detectAssetSourceType,
  looksLikeUrl,
} from './source-type';

export { base64ToArrayBuffer } from './upload';
export { generateUuid, buildAssetPath, extensionForAsset } from './ids';

export { buildRecordFeedbackArgs, type RecordFeedbackArgs } from './feedback';
export { createSequenceGuard, type SequenceGuard } from './sequence-guard';

export type {
  CreateTextMemoryInput,
  CreateUrlMemoryInput,
  UploadAssetInput,
  ListMemoriesOptions,
  CreateMemoryResult,
} from './types';
