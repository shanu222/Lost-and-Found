// The Android app's own chrome: a Material-style top app bar (back arrow and
// screen title on inner screens), a bottom navigation bar with a central
// "Post" button and bottom sheet, pull-to-refresh, an offline banner, in-app
// notification toasts, and a forced-update screen. Used only when isNative.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useAppConfig } from '../lib/appConfig';
import { useUnread } from '../lib/useUnread';
import { autoRegisterNativePush, listenNativePush } from '../lib/push';
import { countryName } from '../lib/format';
import { BellIcon, ChatIcon, HomeIcon, LogoMark, PlusIcon, SearchIcon, SettingsIcon, TagIcon } from '../components/Icons';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { appVersion, compareVersions, hideSplash, isNative, openExternal, tap } from './platform';
import { goBack, isRootPath } from './nav';
import { listenBannerSize, startAds, syncBanner } from './ads';


function useScreenTitle(pathname: string) {
  const { t } = useTranslation();
  const rules: [RegExp, string][] = [
    [/^\/items\/[^/]+\/claim$/, t('claim.title')],
    [/^\/items\//, t('nav.browse')],
    [/^\/found\/new/, t('foundWizard.title')],
    [/^\/lost\/new/, t('lostWizard.title')],
    [/^\/my\/found\/[^/]+\/claims/, t('review.title')],
    [/^\/claims\/[^/]+\/handover/, t('native.handover')],
    [/^\/claims\//, t('native.claim')],
    [/^\/messages\/.+/, t('nav.messages')],
    [/^\/notifications/, t('notifications.title')],
    [/^\/settings/, t('settings.title')],
    [/^\/admin/, t('nav.admin')],
    [/^\/(terms|privacy)/, t('app.name')],
  ];
  return rules.find(([r]) => r.test(pathname))?.[1] ?? t('app.name');
}

const BackIcon = () => (
  <svg className="flip-rtl" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M19 12H5M11 18l-6-6 6-6" />
  </svg>
);

export function NativeAppBar() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const root = isRootPath(pathname);
  const title = useScreenTitle(pathname);
  const onboarded = Boolean(user?.onboarding.completed && user.countryCode);
  const unread = useUnread(onboarded);
  const country = user?.country;

  return (
    <header className="appbar">
      <div className="appbar__inner">
        {root || !onboarded ? (
          <Link to="/" className="appbar__brand" onClick={() => void tap()}>
            <LogoMark size={30} />
            <span>{t('app.name')}</span>
          </Link>
        ) : (
          <>
            <button type="button" className="appbar__icon" aria-label={t('app.back')} onClick={() => { void tap(); goBack(navigate); }}>
              <BackIcon />
            </button>
            <h1 className="appbar__title">{title}</h1>
          </>
        )}
        <div className="appbar__actions">
          {root && country && (
            <Link to="/settings" className="appbar__chip" aria-label={t('header.countryButton', { country: countryName(country.code, country.name) })}>
              <span aria-hidden="true">{country.flag}</span>
            </Link>
          )}
          {!onboarded && <LanguageSwitcher suggested={country?.languages ?? []} />}
          {onboarded && (
            <NavLink to="/notifications" className="appbar__icon" aria-label={t('nav.notificationsCount', { count: unread.notifications })} onClick={() => void tap()}>
              <BellIcon />
              {unread.notifications > 0 && <span className="appbar__badge">{unread.notifications > 9 ? '9+' : unread.notifications}</span>}
            </NavLink>
          )}
          {onboarded && pathname !== '/settings' && (
            <NavLink to="/settings" className="appbar__icon" aria-label={t('nav.settings')} onClick={() => void tap()}>
              <SettingsIcon />
            </NavLink>
          )}
        </div>
      </div>
    </header>
  );
}

function Tab({ to, icon, label, end, badge }: { to: string; icon: ReactNode; label: string; end?: boolean; badge?: number }) {
  return (
    <NavLink to={to} end={end} className="navbar__tab" onClick={() => void tap()}>
      <span className="navbar__pill">
        {icon}
        {badge ? <span className="appbar__badge navbar__badge">{badge > 9 ? '9+' : badge}</span> : null}
      </span>
      <span className="navbar__label">{label}</span>
    </NavLink>
  );
}

export function NativeTabBar() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const unread = useUnread(Boolean(user?.onboarding.completed && user.countryCode));
  const [sheet, setSheet] = useState(false);
  const navigate = useNavigate();
  const go = (to: string) => {
    void tap('medium');
    setSheet(false);
    navigate(to);
  };
  return (
    <>
      <nav className="navbar" aria-label={t('nav.mainNavigation')}>
        <Tab to="/" end icon={<HomeIcon />} label={t('nav.home')} />
        <Tab to="/browse" icon={<SearchIcon />} label={t('nav.browse')} />
        <div className="navbar__fab-slot">
          <button type="button" className="navbar__fab" aria-label={t('native.post')} aria-expanded={sheet} onClick={() => { void tap('medium'); setSheet(true); }}>
            <PlusIcon size={26} />
          </button>
        </div>
        <Tab to="/my" icon={<TagIcon />} label={t('nav.my')} />
        <Tab to="/messages" icon={<ChatIcon />} label={t('nav.messages')} badge={unread.messages} />
      </nav>
      <BottomSheet open={sheet} onClose={() => setSheet(false)} title={t('native.postTitle')}>
        <button type="button" className="sheet-action sheet-action--found" onClick={() => go('/found/new')}>
          <span className="sheet-action__icon" aria-hidden="true">
            <TagIcon />
          </span>
          <span>
            <strong>{t('home.foundButton')}</strong>
            <span>{t('home.foundHint')}</span>
          </span>
        </button>
        <button type="button" className="sheet-action sheet-action--lost" onClick={() => go('/lost/new')}>
          <span className="sheet-action__icon" aria-hidden="true">
            <SearchIcon />
          </span>
          <span>
            <strong>{t('home.lostButton')}</strong>
            <span>{t('home.lostHint')}</span>
          </span>
        </button>
      </BottomSheet>
    </>
  );
}

export function BottomSheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      {open && (
        <div className="sheet__body">
          <span className="sheet__grip" aria-hidden="true" />
          <h2 className="sheet__title">{title}</h2>
          <div className="sheet__actions">{children}</div>
        </div>
      )}
    </dialog>
  );
}

/**
 * Pull down at the top of a screen to reload it: the screen is re-mounted, so
 * it fetches fresh data exactly as when it was first opened.
 */
export function PullToRefresh({ children }: { children: (key: number) => ReactNode }) {
  const { t } = useTranslation();
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [key, setKey] = useState(0);
  const start = useRef<number | null>(null);
  const THRESHOLD = 72;

  useEffect(() => {
    const onStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement;
      // Not inside maps, dialogs, or scrollable inner panes.
      if (window.scrollY > 0 || target.closest('.leaflet-container, dialog, textarea, [data-no-ptr]')) return (start.current = null);
      start.current = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (start.current === null) return;
      const dy = e.touches[0].clientY - start.current;
      if (dy <= 0 || window.scrollY > 0) return setPull(0);
      setPull(Math.min(120, dy * 0.5));
    };
    const onEnd = () => {
      if (start.current === null) return;
      start.current = null;
      setPull((p) => {
        if (p >= THRESHOLD) {
          void tap();
          setRefreshing(true);
          window.dispatchEvent(new Event('fb:refresh-unread'));
          setTimeout(() => {
            setKey((k) => k + 1);
            setRefreshing(false);
          }, 450);
        }
        return 0;
      });
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  const shown = refreshing ? THRESHOLD : pull;
  return (
    <>
      <div
        className={`ptr ${refreshing ? 'ptr--busy' : ''} ${pull >= THRESHOLD ? 'ptr--ready' : ''}`}
        style={{ transform: `translate(-50%, ${shown - 48}px)`, opacity: shown ? 1 : 0 }}
        role="status"
        aria-live="polite"
      >
        <span className="ptr__spinner" aria-hidden="true" />
        <span className="visually-hidden">{refreshing ? t('native.refreshing') : ''}</span>
      </div>
      {children(key)}
    </>
  );
}

/** Small toast at the top for pushes that arrive while the app is open. */
function Toast({ toast, onClose }: { toast: { title: string; body: string; url: string } | null; onClose: () => void }) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(onClose, 5000);
    return () => clearTimeout(id);
  }, [toast, onClose]);
  if (!toast) return null;
  return (
    <button
      type="button"
      className="toast"
      onClick={() => {
        onClose();
        navigate(toast.url);
      }}
    >
      <BellIcon size={20} />
      <span>
        <strong>{toast.title}</strong>
        {toast.body && <span>{toast.body}</span>}
      </span>
    </button>
  );
}

function OfflineBanner() {
  const { t } = useTranslation();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let remove: (() => void) | undefined;
    void import('@capacitor/network').then(async ({ Network }) => {
      setOffline(!(await Network.getStatus()).connected);
      const h = await Network.addListener('networkStatusChange', (s) => setOffline(!s.connected));
      remove = () => void h.remove();
    });
    const on = () => setOffline(true);
    window.addEventListener('fb:offline', on);
    return () => {
      remove?.();
      window.removeEventListener('fb:offline', on);
    };
  }, []);
  if (!offline) return null;
  return (
    <div className="offline-banner" role="status">
      {t('native.offline')}
    </div>
  );
}

function UpdateRequired({ storeUrl }: { storeUrl: string }) {
  const { t } = useTranslation();
  return (
    <div className="native-gate">
      <LogoMark size={64} />
      <h1>{t('native.updateTitle')}</h1>
      <p>{t('native.updateBody')}</p>
      <button type="button" className="btn btn--block btn--lg" onClick={() => void openExternal(storeUrl)}>
        {t('native.updateButton')}
      </button>
    </div>
  );
}

/**
 * Wires Android behaviour into the router: hardware back button, notification
 * taps and app links, push registration after sign-in, splash screen, the
 * forced-update gate (Admin → Settings → minimum app version).
 */
export function NativeBridge({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { status, user } = useAuth();
  const { config, loaded } = useAppConfig();
  const { t } = useTranslation();
  const [toast, setToast] = useState<{ title: string; body: string; url: string } | null>(null);
  const [outdated, setOutdated] = useState(false);
  const lastBack = useRef(0);
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  // Navigation requests from push taps / deep links.
  useEffect(() => {
    const onNav = (e: Event) => navigate((e as CustomEvent<string>).detail);
    window.addEventListener('fb:navigate', onNav);
    return () => window.removeEventListener('fb:navigate', onNav);
  }, [navigate]);

  // Hardware back button: close sheets/dialogs, go back, or leave the app from Home.
  useEffect(() => {
    if (!isNative) return;
    let remove: (() => void) | undefined;
    void import('@capacitor/app').then(async ({ App }) => {
      const h = await App.addListener('backButton', () => {
        const open = document.querySelector('dialog[open]') as HTMLDialogElement | null;
        if (open) return open.close();
        const p = pathRef.current;
        if (p === '/' || p === '/signin' || p === '/onboarding') {
          if (Date.now() - lastBack.current < 2000) return void App.exitApp();
          lastBack.current = Date.now();
          setToast({ title: t('native.pressBackAgain'), body: '', url: p });
          return;
        }
        if (isRootPath(p)) return navigate('/', { replace: true });
        goBack(navigate);
      });
      // https://<web domain>/items/123 opened from a link → same screen in the app.
      const l = await App.addListener('appUrlOpen', ({ url }) => {
        try {
          const u = new URL(url);
          navigate(`${u.pathname}${u.search}`);
        } catch {
          /* ignore */
        }
      });
      remove = () => {
        void h.remove();
        void l.remove();
      };
    });
    return () => remove?.();
  }, [navigate, t]);

  // Splash stays until the session is known and the first screen is drawn.
  useEffect(() => {
    if (status !== 'loading') requestAnimationFrame(() => void hideSplash());
  }, [status]);

  // Push: listen always; register the device once signed in and set up.
  const onForeground = useCallback((title: string, body: string, url: string) => setToast({ title, body, url }), []);
  useEffect(() => void listenNativePush(onForeground), [onForeground]);
  useEffect(() => {
    if (status === 'signedIn' && user?.onboarding.completed && config.native_push_available) void autoRegisterNativePush();
  }, [status, user?.onboarding.completed, config.native_push_available]);

  // Ads (Admin → Settings → Ads): start after the first screen, then follow the route.
  useEffect(() => void listenBannerSize(), []);
  useEffect(() => {
    if (!loaded || status === 'loading') return;
    const id = setTimeout(() => {
      void startAds(config).then(() => syncBanner(pathname));
    }, 400);
    return () => clearTimeout(id);
  }, [loaded, status, config, pathname]);

  // Forced update when this build is older than the admin's minimum version.
  useEffect(() => {
    if (!loaded || !config.min_app_version) return;
    void appVersion().then((v) => setOutdated(Boolean(v && compareVersions(v, config.min_app_version) < 0)));
  }, [loaded, config.min_app_version]);

  if (outdated) return <UpdateRequired storeUrl={config.android_store_url || 'https://play.google.com/store/apps/details?id=com.sustainablesolution360.foundback'} />;
  return (
    <>
      <OfflineBanner />
      <Toast toast={toast} onClose={() => setToast(null)} />
      {children}
    </>
  );
}
