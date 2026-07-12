/**
 * `react-native-url-polyfill/auto` is a side-effect-only subpath import that
 * installs a spec-compliant `URL` / `URLSearchParams` on the React Native
 * runtime (required by @supabase/supabase-js). The package ships types for its
 * root entry but not for the `/auto` subpath, so declare the module here.
 */
declare module 'react-native-url-polyfill/auto';
