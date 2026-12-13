import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kire256.tidebreaker',
  appName: 'Tidebreaker',
  webDir: 'dist',
  backgroundColor: '#07062A',
  android: {
    // the game is fully bundled; no remote content
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: { launchShowDuration: 1200, backgroundColor: '#07062A', showSpinner: false, androidScaleType: 'CENTER_CROP' },
    StatusBar: { overlaysWebView: true },
  },
};

export default config;
