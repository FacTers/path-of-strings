export const APP_NAME = 'Path of Strings';
export const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined) ||
  'https://api.basentranslate.ru/strings-api/index.php';

export const APP_VERSION = '1.0.1';

export const STORAGE = {
  state: 'pos.v1.state',
  catalog: 'pos.v1.catalog',
  songs: 'pos.v1.songs',
  suggestedLyrics: 'pos.v1.suggestedLyrics',
} as const;
