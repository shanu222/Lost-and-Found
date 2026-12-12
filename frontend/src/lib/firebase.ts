// Firebase Authentication for users (Google + email/password). The Firebase
// web config comes from the API (Admin → Settings → Sign-in), so changing
// projects needs no redeploy. The SDK is loaded only when someone signs in.
import type { Auth, User } from 'firebase/auth';
import { api } from './api';
import { getAppConfig } from './appConfig';
import type { SessionResponse } from './types';
import { WEB_URL, isNative } from '../native/platform';

type FirebaseAuthModule = typeof import('firebase/auth');
let loaded: Promise<{ auth: Auth; m: FirebaseAuthModule }> | null = null;
let loadedFor = '';
// The resolved SDK, so a click can open Google's pop-up synchronously.
// Browsers only allow pop-ups opened directly from a click; awaiting a
// network download first makes them block it.
let ready: { auth: Auth; m: FirebaseAuthModule } | null = null;

/**
 * Use our own domain as the auth domain in production: Vercel proxies
 * /__/auth/* to Firebase, so the sign-in helper pages are first-party and
 * redirect sign-in keeps working in browsers that partition third-party
 * storage (Chrome, Safari, Firefox).
 */
function authDomainFor(configured: string) {
  const host = window.location.host;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return local ? configured : host;
}

export function firebaseConfigured() {
  const c = getAppConfig();
  return Boolean(c.firebase_api_key && c.firebase_auth_domain && c.firebase_project_id);
}

async function firebase() {
  const c = getAppConfig();
  const key = `${c.firebase_project_id}|${c.firebase_api_key}|${c.firebase_auth_domain}`;
  if (!loaded || loadedFor !== key) {
    loadedFor = key;
    loaded = (async () => {
      const [{ initializeApp, getApps, deleteApp }, m] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
      await Promise.all(getApps().map((a) => deleteApp(a))); // project changed in admin settings
      const app = initializeApp({
        apiKey: c.firebase_api_key,
        authDomain: authDomainFor(c.firebase_auth_domain),
        projectId: c.firebase_project_id,
        appId: c.firebase_app_id || undefined,
      });
      // No popup/redirect resolver up front: it loads Google's hidden iframe,
      // which only the popup/redirect fallback needs (passed per call below).
      const auth = m.initializeAuth(app, {
        persistence: [m.indexedDBLocalPersistence, m.browserLocalPersistence],
      });
      return { auth, m };
    })();
    loaded.then((v) => (ready = v)).catch(() => (loaded = null));
  }
  return loaded;
}

/** Downloads and initialises Firebase ahead of the click (sign-in page mount). */
export function preloadFirebase() {
  if (firebaseConfigured()) firebase().catch(() => undefined);
}

/** Exchanges the Firebase ID token for a FoundBack session. */
async function exchange(user: User, language: string) {
  const idToken = await user.getIdToken(true);
  return api<SessionResponse>('/auth/firebase', { method: 'POST', body: { idToken, language } });
}

export class NeedsVerification extends Error {
  email: string;
  constructor(email: string) {
    super('EMAIL_NOT_VERIFIED');
    this.email = email;
  }
}

function googleProvider(m: FirebaseAuthModule) {
  const provider = new m.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export async function signInWithGoogle(language: string) {
  // Must reach signInWithPopup without awaiting anything when the SDK is ready.
  const sdk = ready ?? (await firebase());
  const { auth, m } = sdk;
  auth.languageCode = language;
  try {
    const cred = await m.signInWithPopup(auth, googleProvider(m), m.browserPopupRedirectResolver);
    return exchange(cred.user, language);
  } catch (err) {
    // Pop-up blocked (strict browsers, some in-app browsers): use a full-page redirect.
    if ((err as { code?: string })?.code === 'auth/popup-blocked') {
      sessionStorage.setItem('fb_redirect_lang', language);
      await m.signInWithRedirect(auth, googleProvider(m), m.browserPopupRedirectResolver);
      return new Promise<never>(() => undefined); // the page navigates away
    }
    throw err;
  }
}

/**
 * Google's own "Sign in with Google" button returns a Google ID token; Firebase
 * signs in with it directly (a plain HTTPS call — no popup, redirect or iframe).
 */
export async function signInWithGoogleIdToken(idToken: string, language: string) {
  const { auth, m } = ready ?? (await firebase());
  const cred = await m.signInWithCredential(auth, m.GoogleAuthProvider.credential(idToken));
  return exchange(cred.user, language);
}

/**
 * Android: native Google account picker (Credential Manager). Google returns an
 * ID token for our web OAuth client, which Firebase accepts like the web button's.
 */
export async function signInWithGoogleNative(webClientId: string, language: string) {
  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  await SocialLogin.initialize({ google: { webClientId, mode: 'online', skipAuthOnlyAuthorizationAfterSignIn: true } });
  // No `scopes`: the plugin already asks for email, profile and openid, and any
  // explicit scopes make it reject ("You CANNOT use scopes without modifying the
  // main activity"), which users saw as "Something went wrong".
  const res = await SocialLogin.login({ provider: 'google', options: { style: 'bottom' } });
  const idToken = (res.result as { idToken?: string | null }).idToken;
  if (!idToken) throw Object.assign(new Error('no id token'), { code: 'auth/cancelled-popup-request' });
  // Sign out of the plugin so the account picker shows next time.
  void SocialLogin.logout({ provider: 'google' }).catch(() => undefined);
  return signInWithGoogleIdToken(idToken, language);
}

/** Finishes a redirect sign-in when the user comes back to /signin. */
export async function completeRedirectSignIn(): Promise<SessionResponse | null> {
  if (!firebaseConfigured()) return null;
  const language = sessionStorage.getItem('fb_redirect_lang');
  if (!language) return null;
  sessionStorage.removeItem('fb_redirect_lang');
  const { auth, m } = await firebase();
  const result = await m.getRedirectResult(auth, m.browserPopupRedirectResolver);
  return result?.user ? exchange(result.user, language) : null;
}

// Email links must point at the website (the app's own origin is https://localhost).
const actionSettings = () => ({ url: `${isNative ? WEB_URL : window.location.origin}/signin`, handleCodeInApp: false });

export async function signInWithEmail(email: string, password: string, language: string) {
  const { auth, m } = await firebase();
  auth.languageCode = language;
  const cred = await m.signInWithEmailAndPassword(auth, email, password);
  if (!cred.user.emailVerified) throw new NeedsVerification(cred.user.email ?? email);
  return exchange(cred.user, language);
}

export async function createEmailAccount(email: string, password: string, language: string) {
  const { auth, m } = await firebase();
  auth.languageCode = language;
  const cred = await m.createUserWithEmailAndPassword(auth, email, password);
  await m.sendEmailVerification(cred.user, actionSettings());
  throw new NeedsVerification(cred.user.email ?? email);
}

/** After the user clicked the link in the verification email. */
export async function continueAfterVerification(language: string) {
  const { auth } = await firebase();
  const user = auth.currentUser;
  if (!user) throw new Error('auth/no-current-user');
  await user.reload();
  if (!user.emailVerified) throw new NeedsVerification(user.email ?? '');
  return exchange(user, language);
}

export async function resendVerification() {
  const { auth, m } = await firebase();
  if (auth.currentUser) await m.sendEmailVerification(auth.currentUser, actionSettings());
}

export async function sendPasswordReset(email: string, language: string) {
  const { auth, m } = await firebase();
  auth.languageCode = language;
  await m.sendPasswordResetEmail(auth, email, actionSettings());
}

/**
 * After the FoundBack account is deleted, also delete the Firebase login so
 * the email is free again. Best effort: Firebase may require a recent
 * sign-in; if so, signing in again simply creates a fresh FoundBack account.
 */
export async function deleteFirebaseLogin() {
  try {
    const { auth, m } = ready ?? (await firebase());
    if (auth.currentUser) await m.deleteUser(auth.currentUser);
  } catch {
    /* ignore */
  }
}

/** Signs out of Firebase too, so the next person on this device starts fresh. */
export async function firebaseSignOut() {
  if (!loaded) return;
  try {
    const { auth, m } = await loaded;
    await m.signOut(auth);
  } catch {
    /* ignore */
  }
}

/** Maps Firebase error codes to our translation keys. */
export function firebaseErrorKey(err: unknown): string | null {
  const code = (err as { code?: string })?.code;
  if (!code || !code.startsWith('auth/')) return null;
  const map: Record<string, string> = {
    'auth/invalid-credential': 'firebase.wrongPassword',
    'auth/wrong-password': 'firebase.wrongPassword',
    'auth/user-not-found': 'firebase.wrongPassword',
    'auth/invalid-email': 'errors.EMAIL_INVALID',
    'auth/email-already-in-use': 'firebase.emailInUse',
    'auth/weak-password': 'firebase.weakPassword',
    'auth/password-does-not-meet-requirements': 'firebase.weakPassword',
    'auth/too-many-requests': 'firebase.tooMany',
    'auth/popup-blocked': 'firebase.popupBlocked',
    'auth/popup-closed-by-user': 'firebase.cancelled',
    'auth/cancelled-popup-request': 'firebase.cancelled',
    'auth/network-request-failed': 'errors.network',
    'auth/unauthorized-domain': 'firebase.unauthorizedDomain',
    'auth/operation-not-allowed': 'firebase.notEnabled',
    'auth/account-exists-with-different-credential': 'firebase.differentMethod',
    'auth/user-disabled': 'errors.ACCOUNT_BANNED',
  };
  return map[code] ?? 'firebase.generic';
}
