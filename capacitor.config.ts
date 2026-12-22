import type { CapacitorConfig } from '@capacitor/cli';

/** Android app: the same app built with `vite build --mode android`, carried inside the APK. */
const config: CapacitorConfig = {
  appId: 'local.ypiresies.scheduler',
  appName: 'Πρόγραμμα Υπηρεσιών',
  webDir: 'dist-android',
  android: {
    allowMixedContent: false,
  },
};

export default config;
