// Push notifications.
// * Browser / installed PWA: Web Push with the API's VAPID key.
// * Android app: Firebase Cloud Messaging through @capacitor/push-notifications;
//   the device token is registered at /api/push/native/register.
import { api } from './api';
import { isNative, navigateTo, platform, storeGet, storeSet } from '../native/platform';

const b64ToUint8 = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () => isNative || ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);

type PushState = 'unsupported' | 'denied' | 'on' | 'off';

// ------------------------------------------------------------------ native
// Set at build time when android/app/google-services.json is present (see the
// Android workflow). Without Firebase in the build, registering would crash.
const NATIVE_PUSH_BUILT = import.meta.env.VITE_NATIVE_PUSH === '1';
const TOKEN_KEY = 'fb_fcm_token';
const OFF_KEY = 'fb_push_off'; // the user switched notifications off in Settings

async function nativePush() {
  return (await import('@capacitor/push-notifications')).PushNotifications;
}

/** Ask Android for the FCM token (resolves when the 'registration' event fires). */
async function obtainToken(): Promise<string | null> {
  const P = await nativePush();
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      void ok.then((h) => h.remove());
      void bad.then((h) => h.remove());
      resolve(v);
    };
    const ok = P.addListener('registration', (t) => finish(t.value));
    const bad = P.addListener('registrationError', () => finish(null));
    P.register().catch(() => finish(null)); // fails when google-services.json is missing
    setTimeout(() => finish(null), 15000);
  });
}

async function nativeStatus(): Promise<PushState> {
  if (!NATIVE_PUSH_BUILT) return 'unsupported';
  try {
    const P = await nativePush();
    const perm = await P.checkPermissions();
    if (perm.receive === 'denied') return 'denied';
    if (perm.receive !== 'granted') return 'off';
    return (await storeGet(TOKEN_KEY)) && !(await storeGet(OFF_KEY)) ? 'on' : 'off';
  } catch {
    return 'unsupported';
  }
}

async function nativeEnable(): Promise<boolean> {
  if (!NATIVE_PUSH_BUILT) return false;
  const P = await nativePush();
  let perm = await P.checkPermissions();
  if (perm.receive !== 'granted') perm = await P.requestPermissions();
  if (perm.receive !== 'granted') return false;
  await P.createChannel({
    id: 'foundback_updates',
    name: 'Claims, matches and messages',
    description: 'Matches for your lost items, claims, messages and handover reminders',
    importance: 4,
    visibility: 1,
    lights: true,
    lightColor: '#F0A23B',
    vibration: true,
  }).catch(() => undefined);
  const token = await obtainToken();
  if (!token) return false;
  await api('/push/native/register', { method: 'POST', body: { token, platform } });
  await storeSet(TOKEN_KEY, token);
  await storeSet(OFF_KEY, null);
  return true;
}

async function nativeDisable() {
  const token = await storeGet(TOKEN_KEY);
  if (token) await api('/push/native/unregister', { method: 'POST', body: { token } }).catch(() => undefined);
  await storeSet(OFF_KEY, '1');
}

/** On sign-out: stop this device receiving the previous user's notifications. */
export async function unregisterNativePush() {
  if (!isNative || !NATIVE_PUSH_BUILT) return;
  const token = await storeGet(TOKEN_KEY);
  if (token) await api('/push/native/unregister', { method: 'POST', body: { token } }).catch(() => undefined);
  await storeSet(TOKEN_KEY, null);
}

/**
 * After sign-in (native): register this device automatically, asking for the
 * Android 13+ notification permission once. Respects "off" in Settings.
 */
export async function autoRegisterNativePush() {
  if (!isNative || !NATIVE_PUSH_BUILT || (await storeGet(OFF_KEY))) return;
  try {
    await nativeEnable();
  } catch {
    /* not configured yet (no google-services.json) or offline */
  }
}

let listening = false;
/** Taps on notifications open the right screen; foreground pushes refresh counters. */
export async function listenNativePush(onForeground: (title: string, body: string, url: string) => void) {
  if (!isNative || !NATIVE_PUSH_BUILT || listening) return;
  listening = true;
  try {
    const P = await nativePush();
    await P.addListener('pushNotificationActionPerformed', (a) => {
      const url = (a.notification.data as { url?: string } | undefined)?.url;
      navigateTo(url && url.startsWith('/') ? url : '/notifications');
    });
    await P.addListener('pushNotificationReceived', (n) => {
      window.dispatchEvent(new Event('fb:refresh-unread'));
      onForeground(n.title ?? '', n.body ?? '', ((n.data as { url?: string } | undefined)?.url) ?? '/notifications');
    });
  } catch {
    listening = false;
  }
}

// ------------------------------------------------------------------ public API
export async function pushStatus(): Promise<PushState> {
  if (isNative) return nativeStatus();
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

export async function enablePush(): Promise<boolean> {
  if (isNative) return nativeEnable();
  const { publicKey } = await api<{ publicKey: string | null }>('/push/key');
  if (!publicKey || !pushSupported()) return false;
  if ((await Notification.requestPermission()) !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) });
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await api('/push/subscribe', { method: 'POST', body: { endpoint: json.endpoint, keys: json.keys } });
  return true;
}

export async function disablePush() {
  if (isNative) return nativeDisable();
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}
