/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BRAVE_SEARCH_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.png';
declare module '*.jpg';
declare module '*.jpeg';
declare module '*.svg';
declare module '*.gif';
