/// <reference types="vite/client" />

declare const __APP_VERSION__: string
declare const __APP_AUTHOR_NAME__: string
declare const __APP_AUTHOR_URL__: string

interface ImportMeta {
  env: {
    DEV: boolean
    PROD: boolean
    MODE: string
  }
}
