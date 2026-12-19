/**
 * What the Notifications section should show, as a pure decision over what the browser reports, so
 * the cases (iOS install instructions, truly unsupported, server without keys, denied, on, off) are
 * testable without a browser.
 */
export type PushUiState = 'checking' | 'install' | 'unsupported' | 'denied' | 'off' | 'on' | 'server';

/** The browser facts the decision reads. */
export type PushFacts = {
  userAgent: string;
  /** Home-screen web app: iOS sets `navigator.standalone`, other browsers the display-mode media query. */
  standalone: boolean;
  /** `serviceWorker`, `PushManager` and `Notification` are available in this context. */
  supported: boolean;
  permission: NotificationPermission;
  /** This browser already holds a push subscription. */
  subscribed: boolean;
  /** The server returned its VAPID public key; false when it answered 503 push_not_configured. */
  serverConfigured: boolean;
};

const IOS_USER_AGENT = /iPad|iPhone|iPod/;

/** iPhone, iPad or iPod, as the user agent declares it. */
export function isIos(userAgent: string): boolean {
  return IOS_USER_AGENT.test(userAgent);
}

/** Major and minor iOS version from the user agent, or undefined when it names none. */
function iosVersion(userAgent: string): number | undefined {
  const match = /OS (\d+)[._](\d+)/.exec(userAgent);
  if (!match) return undefined;
  return Number(match[1]) * 100 + Number(match[2]);
}

/** Web push reaches installed web apps only, and only since iOS 16.4. */
function iosSupportsWebPush(userAgent: string): boolean {
  const version = iosVersion(userAgent);
  return version !== undefined && version >= 16 * 100 + 4;
}

/** Whether the page runs as an installed web app: iOS sets `navigator.standalone`. */
export function isStandalone(nav: { standalone?: boolean }, displayModeMatches: boolean): boolean {
  return nav.standalone === true || displayModeMatches;
}

/** Brave exposes `navigator.brave`, which is the reliable way to tell it from other Chromium browsers. */
export function isBrave(nav: { brave?: unknown } | undefined): boolean {
  return typeof nav?.brave !== 'undefined';
}

/**
 * The state the Notifications section renders before any click. Supported browsers with a denied
 * permission say so first, because unblocking the site is in the user's hands; the next thing is
 * whether the server has its VAPID keys. Without support, an iPhone or iPad on iOS 16.4+ still gets
 * push once the app is added to the Home Screen, so it gets the install steps instead of "cannot".
 */
export function pushUiState(facts: PushFacts): PushUiState {
  if (!facts.supported) {
    if (isIos(facts.userAgent) && iosSupportsWebPush(facts.userAgent) && !facts.standalone) return 'install';
    return 'unsupported';
  }
  if (facts.permission === 'denied') return 'denied';
  if (!facts.serverConfigured) return 'server';
  return facts.subscribed ? 'on' : 'off';
}

/** The API failure that means the Worker has no VAPID keys, not that the browser failed. */
export function isServerNotConfigured(code: unknown): boolean {
  return code === 'push_not_configured';
}
