import type { CapacitorConfig } from '@capacitor/core';

/**
 * Open-source Capacitor Android wrapper configuration for Chorona.
 * Uses HTTPS local origin on Android WebView so WebCodecs, OPFS, AudioWorklet,
 * MediaDevices (camera/mic), and WebGL2 all run with secure-context permissions.
 */
const config: CapacitorConfig = {
  appId: 'org.chorona.editor',
  appName: 'Chorona',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
