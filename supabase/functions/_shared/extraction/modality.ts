/**
 * Modality classification and model-input assembly (brief §8).
 *
 * Pure: given a memory row, already-fetched source metadata, and an optional
 * signed asset URL, build the `ExtractionInput` for the provider. Network
 * fetching happens elsewhere (`fetchSourceMetadata`), keeping this testable.
 */

import type { ExtractionInput } from '../contracts/index.ts';
import { isInstagramUrl, isYouTubeUrl, type SourceMetadata } from './metadata.ts';

export type Modality =
  | 'text'
  | 'web'
  | 'youtube'
  | 'instagram'
  | 'image'
  | 'video'
  | 'file'
  | 'unknown';

export interface ProcessableMemory {
  id: string;
  sourceType: string;
  sourceUrl?: string;
  canonicalUrl?: string;
  rawText?: string;
  assetPath?: string;
  mimeType?: string;
  captureContext?: Record<string, unknown>;
}

/**
 * Determine the processing modality. Trusts the declared `sourceType` but
 * recovers YouTube/Instagram from a generic `web_url` when the URL reveals it.
 */
export function detectModality(memory: ProcessableMemory): Modality {
  switch (memory.sourceType) {
    case 'text':
      return 'text';
    case 'youtube':
      return 'youtube';
    case 'instagram':
      return 'instagram';
    case 'image':
    case 'screenshot':
    case 'photo':
      return 'image';
    case 'video':
      return 'video';
    case 'file':
      return 'file';
    case 'web_url': {
      const url = memory.sourceUrl ?? '';
      if (isYouTubeUrl(url)) return 'youtube';
      if (isInstagramUrl(url)) return 'instagram';
      return 'web';
    }
    default: {
      if (memory.sourceUrl) {
        if (isYouTubeUrl(memory.sourceUrl)) return 'youtube';
        if (isInstagramUrl(memory.sourceUrl)) return 'instagram';
        return 'web';
      }
      if (memory.rawText) return 'text';
      if (memory.assetPath) return 'image';
      return 'unknown';
    }
  }
}

/** Whether a modality is a metadata-only URL source (used for review policy). */
export function isUrlOnlyModality(modality: Modality): boolean {
  return modality === 'web' || modality === 'youtube' || modality === 'instagram';
}

export interface BuildInputResult {
  input: ExtractionInput;
  /** True when the source needs online metadata that could not be fetched. */
  metadataMissing: boolean;
  /** True when the modality can only be partially processed (e.g. large video). */
  partial: boolean;
}

/**
 * Assemble the provider input. `metadata` should be the result of
 * `fetchSourceMetadata` (or an empty/unavailable object for pure text/asset
 * modalities). `assetSignedUrl` is a short-lived signed URL when the memory has
 * a private asset.
 */
export function buildExtractionInput(
  memory: ProcessableMemory,
  metadata: SourceMetadata | undefined,
  assetSignedUrl: string | undefined,
): BuildInputResult {
  const modality = detectModality(memory);
  const sourceMetadata = metadata && metadata.available ? toRecord(metadata) : undefined;
  const metadataMissing = isUrlOnlyModality(modality) && !sourceMetadata;

  const input: ExtractionInput = {
    memoryId: memory.id,
    sourceType: memory.sourceType,
    rawText: memory.rawText,
    sourceUrl: memory.canonicalUrl ?? memory.sourceUrl,
    sourceMetadata,
    assetSignedUrl,
    mimeType: memory.mimeType,
    captureContext: memory.captureContext,
  };

  // Video: only feed the model directly when a signed URL exists; otherwise the
  // pipeline treats it as partial and will route to needs_review.
  const partial = modality === 'video' && !assetSignedUrl;

  return { input, metadataMissing, partial };
}

function toRecord(meta: SourceMetadata): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (v !== undefined && k !== 'available') out[k] = v;
  }
  return out;
}
