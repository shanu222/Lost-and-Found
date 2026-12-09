/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional: call the API directly instead of through the /api rewrite. */
  readonly VITE_API_URL?: string;
  /** Android app: public website address (API calls and email links). */
  readonly VITE_WEB_URL?: string;
  /** Android app: "1" when the build includes google-services.json (push notifications). */
  readonly VITE_NATIVE_PUSH?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
