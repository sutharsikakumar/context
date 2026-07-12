/**
 * Ambient declarations for optional Expo native modules that the memory upload
 * path depends on but that are NOT yet listed in package.json.
 *
 * ⚠️ INTEGRATION NOTE: before the app is run on a device/simulator, add these
 * to package.json with `npx expo install expo-file-system`. Once installed the
 * package ships its own types; DELETE the matching block below to avoid a
 * duplicate-declaration conflict. These shims exist only so `tsc` and the
 * renderer-light vitest suite pass without the native package present.
 *
 * Scope is intentionally minimal — only the surface `src/services/memory/upload.ts`
 * calls is declared. See the SDK 57 docs before extending:
 * https://docs.expo.dev/versions/v57.0.0/sdk/filesystem/
 */

declare module 'expo-file-system' {
  /** Base64 encoding option for readAsStringAsync. */
  export enum EncodingType {
    UTF8 = 'utf8',
    Base64 = 'base64',
  }

  export interface ReadAsStringOptions {
    encoding?: EncodingType | 'utf8' | 'base64';
    length?: number;
    position?: number;
  }

  export interface FileInfo {
    exists: boolean;
    uri: string;
    size?: number;
    isDirectory?: boolean;
    modificationTime?: number;
    md5?: string;
  }

  export function readAsStringAsync(
    fileUri: string,
    options?: ReadAsStringOptions,
  ): Promise<string>;

  export function getInfoAsync(
    fileUri: string,
    options?: { md5?: boolean; size?: boolean },
  ): Promise<FileInfo>;
}

/**
 * `react-native-url-polyfill/auto` is a side-effect-only subpath import that
 * installs a spec-compliant `URL` / `URLSearchParams` on the React Native
 * runtime (required by @supabase/supabase-js). The package ships types for its
 * root entry but not for the `/auto` subpath, so declare the module here.
 */
declare module 'react-native-url-polyfill/auto';
