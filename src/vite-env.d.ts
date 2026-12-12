/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly KLOCK_EDITION?: 'oss' | 'cloud';
  readonly KLOCK_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
