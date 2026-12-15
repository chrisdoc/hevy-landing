/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_UMAMI_SCRIPT_URL?: string;
  readonly PUBLIC_UMAMI_WEBSITE_ID?: string;
  readonly PUBLIC_UMAMI_SCRIPT_INTEGRITY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  amplitude?: {
    init(apiKey: string, options?: Record<string, unknown>): void;
    track(eventType: string): void;
  };
}
