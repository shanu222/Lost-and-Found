import type { CapacitorConfig } from '@capacitor/cli';

// FoundBack Android app. The screens are bundled in the app (dist/), not
// loaded from the website; the API is called on the FoundBack domain.
const config: CapacitorConfig = {
  appId: 'com.sustainablesolution360.foundback',
  appName: 'FoundBack',
  webDir: 'dist',
  backgroundColor: '#0a3436',
  loggingBehavior: 'none',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      style: 'DARK',
    },
    SplashScreen: {
      launchAutoHide: false,
      launchShowDuration: 3000,
      launchFadeOutDuration: 200,
      backgroundColor: '#0a3436',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    Keyboard: {
      resizeOnFullScreen: true,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    SocialLogin: {
      providers: {
        google: true,
        facebook: false,
        apple: false,
        twitter: false,
      },
    },
  },
};

export default config;
