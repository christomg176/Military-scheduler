/**
 * The same app ships as a website/PWA and as packaged apps (Windows, Android).
 * The packaged apps carry their files inside them: no service worker, no
 * browser install offer, and files are saved through the operating system.
 */
export const PLATFORM = __APP_PLATFORM__;
export const IS_PACKAGED_APP = PLATFORM !== 'web';
