/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

declare const __APP_VERSION__: string;
/** Which build this is: the browser/PWA build, or a packaged app. */
declare const __APP_PLATFORM__: 'web' | 'windows' | 'android';
