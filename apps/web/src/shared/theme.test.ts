import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  parseThemePreference,
  readCookie,
  readThemePreference,
  resolveTheme,
  THEME_INIT_SCRIPT,
  themeAttribute,
} from './theme.ts';

describe('parseThemePreference', () => {
  it('accepts the two explicit choices and the system', () => {
    assert.equal(parseThemePreference('light'), 'light');
    assert.equal(parseThemePreference('dark'), 'dark');
    assert.equal(parseThemePreference('system'), 'system');
  });

  it('falls back to the system for a missing, empty or foreign value', () => {
    for (const raw of [undefined, null, '', 'Dark', 'sepia', 'true']) {
      assert.equal(parseThemePreference(raw), 'system');
    }
  });
});

describe('readCookie', () => {
  it('finds one cookie among several and ignores the others', () => {
    assert.equal(readCookie('theme=dark; sidebar_state=true', 'theme'), 'dark');
    assert.equal(readCookie('sidebar_state=true; theme=light; locale=es', 'theme'), 'light');
  });

  it('reads a name that merely ends the same as the wanted one', () => {
    assert.equal(readCookie('color_theme=light; theme=dark', 'theme'), 'dark');
    assert.equal(readCookie('theme=light', 'otheme'), undefined);
  });

  it('returns undefined when the cookie is absent or the jar is empty', () => {
    assert.equal(readCookie('locale=es', 'theme'), undefined);
    assert.equal(readCookie('', 'theme'), undefined);
  });
});

describe('readThemePreference', () => {
  it('reads the preference the cookie holds', () => {
    assert.equal(readThemePreference('theme=light'), 'light');
    assert.equal(readThemePreference('theme=dark; locale=es'), 'dark');
  });

  it('is the system when the cookie is missing or holds no valid choice', () => {
    assert.equal(readThemePreference(''), 'system');
    assert.equal(readThemePreference('theme=; locale=es'), 'system');
    assert.equal(readThemePreference('theme=blue'), 'system');
  });
});

describe('resolveTheme', () => {
  it('follows the system when nothing was chosen', () => {
    assert.equal(resolveTheme('system', true), 'dark');
    assert.equal(resolveTheme('system', false), 'light');
  });

  it('lets an explicit choice win over the system, in both directions', () => {
    assert.equal(resolveTheme('light', true), 'light');
    assert.equal(resolveTheme('dark', false), 'dark');
  });
});

describe('themeAttribute', () => {
  it('omits the attribute for the system, so prefers-color-scheme decides', () => {
    assert.equal(themeAttribute('system'), undefined);
  });

  it('sets the attribute for an explicit choice', () => {
    assert.equal(themeAttribute('light'), 'light');
    assert.equal(themeAttribute('dark'), 'dark');
  });
});

describe('THEME_INIT_SCRIPT', () => {
  it('matches only an explicit choice, and does nothing when there is none', () => {
    const pattern = new RegExp(THEME_INIT_SCRIPT.match(/match\(\/(.*)\/\)/)?.[1] ?? '');
    assert.equal('theme=dark'.match(pattern)?.[1], 'dark');
    assert.equal('locale=es; theme=light'.match(pattern)?.[1], 'light');
    assert.equal('locale=es'.match(pattern), null);
    assert.equal('color_theme=light'.match(pattern), null);
  });
});
