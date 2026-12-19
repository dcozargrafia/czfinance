/**
 * The reader's theme. It lives in a cookie, not in the settings table, because the document has to be
 * painted in the right scheme on the first pass: signed-in routes are `ssr: false`, so the saved
 * settings are not available until after hydration (docs/design.md).
 */
export type ThemePreference = 'system' | 'light' | 'dark';

export const THEME_COOKIE = 'theme';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Unknown or stale cookie values fall back to the system rather than to a guess. */
export function parseThemePreference(raw: string | null | undefined): ThemePreference {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

/** One cookie by name, or undefined. Split by hand: no dependency for a single value. */
export function readCookie(cookie: string, name: string): string | undefined {
  for (const part of cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}

/** The preference stored on this device; the system when there is none. */
export function readThemePreference(cookie: string = document.cookie): ThemePreference {
  return parseThemePreference(readCookie(cookie, THEME_COOKIE));
}

/** Stores the choice for a year. `system` is written too, so it can undo an explicit choice. */
export function writeThemePreference(preference: ThemePreference): void {
  document.cookie = `${THEME_COOKIE}=${preference}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
}

/** The theme actually painted. An explicit choice wins over the system, in both directions. */
export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): 'light' | 'dark' {
  if (preference !== 'system') return preference;
  return systemPrefersDark ? 'dark' : 'light';
}

/** `data-theme` carries only an explicit choice: absent lets `prefers-color-scheme` decide. */
export function themeAttribute(preference: ThemePreference): 'light' | 'dark' | undefined {
  return preference === 'system' ? undefined : preference;
}

/** Applies the choice to `html`; the tokens and `color-scheme` follow from it. */
export function applyThemePreference(preference: ThemePreference): void {
  const root = document.documentElement;
  // Transitions would ease the swap and leave text on the old palette (styles.css explains); the
  // flag drops on the next frame, once the new colors are computed.
  root.dataset.themeSwitching = '';
  const attribute = themeAttribute(preference);
  if (attribute) root.dataset.theme = attribute;
  else delete root.dataset.theme;
  requestAnimationFrame(() => delete root.dataset.themeSwitching);
}

/**
 * The script inlined in `<head>`: it reads the cookie and sets `data-theme` before the first paint,
 * so a reader who chose dark never sees the light page first. Kept in this module so the cookie name
 * has one home. It runs on every document, so it must stay silent and total.
 */
export const THEME_INIT_SCRIPT = `try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark)/);if(m)document.documentElement.dataset.theme=m[1]}catch(e){}`;
