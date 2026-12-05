// Native (Android) integration. Everything here is a no-op in the browser, so
// the same code base ships to Vercel and to Google Play.
//
// The app bundles its screens (no website is loaded): Capacitor serves them
// from https://localhost and the API is called on the FoundBack domain with
// bearer tokens. Native plugins are imported lazily so the web build never
// downloads them.
import { Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // 'android' | 'ios' | 'web'

/** Public web address, used for links that must open outside the app (emails, sharing). */
export const WEB_URL = ((import.meta.env.VITE_WEB_URL as string | undefined) || 'https://lost-and-found-tau-rose.vercel.app').replace(/\/$/, '');

/** Navigate from non-React code (push taps, deep links). Handled by <NativeBridge>. */
export const navigateTo = (path: string) => window.dispatchEvent(new CustomEvent('fb:navigate', { detail: path }));

/** Light haptic tick on taps (tabs, primary actions). */
export async function tap(kind: 'light' | 'medium' | 'success' = 'light') {
  if (!isNative) return;
  try {
    const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics');
    if (kind === 'success') await Haptics.notification({ type: NotificationType.Success });
    else await Haptics.impact({ style: kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light });
  } catch {
    /* no vibrator */
  }
}

/** Secure-ish key/value storage in the app's private data (not backed up: allowBackup=false). */
export async function storeGet(key: string): Promise<string | null> {
  if (!isNative) return null;
  const { Preferences } = await import('@capacitor/preferences');
  return (await Preferences.get({ key })).value;
}
export async function storeSet(key: string, value: string | null) {
  if (!isNative) return;
  const { Preferences } = await import('@capacitor/preferences');
  if (value === null) await Preferences.remove({ key });
  else await Preferences.set({ key, value });
}

/** App version from the installed package (e.g. "1.0.0"). */
export async function appVersion(): Promise<string | null> {
  if (!isNative) return null;
  const { App } = await import('@capacitor/app');
  return (await App.getInfo()).version;
}

/** -1 / 0 / 1 for dotted versions ("1.2.10" > "1.2.9"). */
export function compareVersions(a: string, b: string) {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Open a URL in the system browser / external app (store, maps, mail). */
export async function openExternal(url: string) {
  if (!isNative) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  if (/^https?:/i.test(url)) {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url, toolbarColor: '#0a3436' });
  } else {
    window.location.href = url; // tel:, mailto:, geo: are handed to Android
  }
}

/** Save text as a file and open the Android share sheet (used for "Download my data"). */
export async function shareTextFile(filename: string, text: string, mime = 'application/json') {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const res = await Filesystem.writeFile({ path: filename, data: text, directory: Directory.Cache, encoding: Encoding.UTF8, recursive: true });
  await Share.share({ title: filename, files: [res.uri], dialogTitle: filename }).catch(() => undefined);
  void mime;
}

/** Share a link with the Android share sheet (falls back to the Web Share API / clipboard). */
export async function shareLink(title: string, url: string) {
  if (isNative) {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title, url, dialogTitle: title }).catch(() => undefined);
    return;
  }
  if (navigator.share) await navigator.share({ title, url }).catch(() => undefined);
  else await navigator.clipboard?.writeText(url);
}

let started = false;
/**
 * One-time native setup before the first render: status bar, keyboard, splash,
 * links. Push, back button and deep links are wired in <NativeBridge>.
 */
export async function initNative() {
  if (!isNative || started) return;
  started = true;
  document.documentElement.classList.add('native', `native-${platform}`);
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: Style.Dark }); // light icons on the teal app bar
  } catch {
    /* ignore */
  }
  try {
    const { Keyboard, KeyboardResize } = await import('@capacitor/keyboard');
    await Keyboard.setResizeMode({ mode: KeyboardResize.Native }).catch(() => undefined);
    void Keyboard.addListener('keyboardWillShow', () => document.documentElement.classList.add('keyboard-open'));
    void Keyboard.addListener('keyboardWillHide', () => document.documentElement.classList.remove('keyboard-open'));
  } catch {
    /* ignore */
  }
  // Links to other sites open in the system browser, never inside the app.
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute('href') ?? '';
      if (/^(tel|mailto|geo|sms):/i.test(href)) return; // Android handles these
      if (/^https?:\/\//i.test(href) && new URL(href).host !== window.location.host) {
        e.preventDefault();
        void openExternal(href);
      }
    },
    true,
  );
}

/** Hide the launch screen once the first screen has rendered. */
export async function hideSplash() {
  if (!isNative) return;
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide({ fadeOutDuration: 250 });
  } catch {
    /* ignore */
  }
}
