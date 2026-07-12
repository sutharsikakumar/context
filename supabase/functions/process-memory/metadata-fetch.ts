/**
 * Metadata-fetch adapter for the pipeline. Wraps the SSRF-hardened fetchers in
 * `_shared/extraction/metadata.ts` and selects the right one by modality.
 *
 * `SafeFetchDeps` (DNS resolution + fetch) are injected, so this module has no
 * Deno-only calls and can be constructed with fakes in tests. The Deno handler
 * supplies `Deno.resolveDns` and the global `fetch`.
 */

import type { Modality } from '../_shared/extraction/modality.ts';
import {
  fetchInstagramMetadata,
  fetchWebMetadata,
  fetchYouTubeMetadata,
  type MetadataFetchConfig,
  type SourceMetadata,
} from '../_shared/extraction/metadata.ts';
import type { SafeFetchDeps } from '../_shared/extraction/ssrf.ts';
import type { LoadedMemory } from './store.ts';

export interface MetadataFetcherOptions {
  deps: SafeFetchDeps;
  config: MetadataFetchConfig;
}

/** Build the `FetchMetadataFn` the pipeline expects from injected deps. */
export function makeMetadataFetcher(opts: MetadataFetcherOptions) {
  return async function fetchMetadata(
    memory: LoadedMemory,
    modality: Modality,
  ): Promise<SourceMetadata | undefined> {
    const url = memory.canonicalUrl ?? memory.sourceUrl;
    if (!url) return undefined;
    switch (modality) {
      case 'youtube':
        return await fetchYouTubeMetadata(url, opts.deps, opts.config);
      case 'instagram':
        return await fetchInstagramMetadata(url, opts.deps, opts.config);
      case 'web':
        return await fetchWebMetadata(url, opts.deps, opts.config);
      default:
        return undefined;
    }
  };
}
