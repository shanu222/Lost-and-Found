// Google AdMob in the Android app. Controlled live from Admin → Settings → Ads.
//  * A banner above the bottom navigation on Home and Browse only.
//  * A full-screen ad after a successful post, at most once every N minutes.
//  * Never on claims, handover, messages, sign-in or admin screens.
//  * Google's consent form (UMP) is shown first where the law requires it
//    (EEA, UK, Switzerland); no ads are requested until it allows them.
import { isNative, storeGet, storeSet } from './platform';
import type { AppConfig } from '../lib/appConfig';

type AdMobModule = typeof import('@capacitor-community/admob');
let mod: AdMobModule | null = null;
let ready = false; // initialised and allowed to request ads
let starting: Promise<boolean> | null = null;
let privacyRequired = false;
let interstitialLoaded = false;
let bannerShown = false;
let bannerKey = ''; // unit + test mode of the banner on screen, so settings reloads don't re-request it
let cfg: AdsConfig | null = null;

const BANNER_PATHS = [/^\/$/, /^\/browse$/];
const LAST_KEY = 'fb_last_interstitial';

type AdsConfig = Pick<AppConfig, 'ads_enabled' | 'ads_test_mode' | 'admob_banner_id' | 'admob_interstitial_id' | 'ads_interstitial_minutes'>;

const adsOn = (c: AdsConfig | null) => Boolean(isNative && c?.ads_enabled);

/** Consent + SDK start. Safe to call repeatedly. */
export function startAds(config: AdsConfig): Promise<boolean> {
  cfg = config;
  if (!adsOn(config)) return Promise.resolve(false);
  starting ??= (async () => {
    try {
      mod = await import('@capacitor-community/admob');
      const { AdMob, AdmobConsentStatus, InterstitialAdPluginEvents } = mod;
      let info = await AdMob.requestConsentInfo();
      if (info.status === AdmobConsentStatus.REQUIRED && info.isConsentFormAvailable) info = await AdMob.showConsentForm();
      privacyRequired = String(info.privacyOptionsRequirementStatus) === 'REQUIRED';
      if (!info.canRequestAds) return false;
      await AdMob.initialize({ initializeForTesting: config.ads_test_mode, tagForChildDirectedTreatment: false });
      await AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => {
        interstitialLoaded = false;
        void preloadInterstitial();
      });
      ready = true;
      void preloadInterstitial();
      return true;
    } catch {
      starting = null; // offline or SDK error: try again on the next screen
      return false;
    }
  })();
  return starting;
}

async function preloadInterstitial() {
  if (!ready || !mod || !cfg || interstitialLoaded || !cfg.ads_interstitial_minutes) return;
  if (!cfg.admob_interstitial_id && !cfg.ads_test_mode) return;
  try {
    await mod.AdMob.prepareInterstitial({ adId: cfg.admob_interstitial_id, isTesting: cfg.ads_test_mode });
    interstitialLoaded = true;
  } catch {
    interstitialLoaded = false;
  }
}

/** Pixel height of the bottom navigation (dp in the WebView). */
const navHeight = () => Math.round(document.querySelector('.navbar')?.getBoundingClientRect().height ?? 0);

/** Show or hide the banner for the current screen. */
export async function syncBanner(pathname: string) {
  const want = adsOn(cfg) && BANNER_PATHS.some((r) => r.test(pathname)) && Boolean(cfg?.admob_banner_id || cfg?.ads_test_mode);
  if (!want) {
    if (bannerShown && mod) await mod.AdMob.hideBanner().catch(() => undefined);
    bannerShown = false; bannerKey = '';
    document.documentElement.classList.remove('has-banner');
    return;
  }
  if (!(await startAds(cfg!)) || !mod) return;
  const key = `${cfg!.admob_banner_id}|${cfg!.ads_test_mode}`;
  if (bannerShown && key === bannerKey) return; // already showing this unit (AdMob refreshes it itself)
  const { AdMob, BannerAdSize, BannerAdPosition } = mod;
  try {
    await AdMob.showBanner({
      adId: cfg!.admob_banner_id,
      isTesting: cfg!.ads_test_mode,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin: navHeight(),
    });
    bannerShown = true; bannerKey = key;
    document.documentElement.classList.add('has-banner');
  } catch {
    bannerShown = false; bannerKey = '';
    document.documentElement.classList.remove('has-banner');
  }
}

/** Banner height for padding the page so nothing hides behind it. */
export async function listenBannerSize() {
  if (!isNative) return;
  const m = await import('@capacitor-community/admob');
  await m.AdMob.addListener(m.BannerAdPluginEvents.SizeChanged, (s) => {
    document.documentElement.style.setProperty('--banner-h', `${Math.round(s.height)}px`);
  });
  await m.AdMob.addListener(m.BannerAdPluginEvents.FailedToLoad, () => {
    document.documentElement.classList.remove('has-banner');
  });
}

/** After a successful post: one full-screen ad, at most every N minutes. */
export async function adAfterPost() {
  if (!ready || !mod || !cfg?.ads_interstitial_minutes || !interstitialLoaded) return;
  const last = Number((await storeGet(LAST_KEY)) ?? 0);
  if (Date.now() - last < cfg.ads_interstitial_minutes * 60_000) return;
  try {
    await storeSet(LAST_KEY, String(Date.now()));
    await mod.AdMob.showInterstitial();
  } catch {
    /* not loaded */
  }
}

/** Settings → "Ad privacy choices" (required by Google where consent applies). */
export const adPrivacyRequired = () => ready && privacyRequired;
export async function showAdPrivacyOptions() {
  if (mod) await mod.AdMob.showPrivacyOptionsForm().catch(() => undefined);
}
