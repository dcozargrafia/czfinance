import { Monitor, Moon, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { m } from '#/shared/i18n';
import {
  applyThemePreference,
  readThemePreference,
  resolveTheme,
  writeThemePreference,
  type ThemePreference,
} from '#/shared/theme';
import { Button } from '@dqfinance/ui/button';
import { Field, FieldLabel } from '@dqfinance/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dqfinance/ui/select';

/*
 * One preference for the whole page, shared by the shell button, the Settings picker and the toaster,
 * so they cannot disagree. A module store instead of a provider: `__root` renders the toaster outside
 * the signed-in shell.
 */
const listeners = new Set<() => void>();
let current: ThemePreference | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function preference(): ThemePreference {
  current ??= readThemePreference();
  return current;
}

const serverPreference = () => 'system' as const;

function choose(next: ThemePreference) {
  if (next === preference()) return;
  current = next;
  writeThemePreference(next);
  applyThemePreference(next);
  for (const listener of listeners) listener();
}

const systemQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

function subscribeSystem(listener: () => void) {
  const query = systemQuery();
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

const systemPrefersDark = () => systemQuery().matches;
const serverSystemPrefersDark = () => false;

/** The choice as stored, read after hydration so the server and the client render the same markup. */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, preference, serverPreference);
}

/** The theme on screen: the reader's choice, or the system's when there is none. */
export function useResolvedTheme(): 'light' | 'dark' {
  const choice = useThemePreference();
  const prefersDark = useSyncExternalStore(subscribeSystem, systemPrefersDark, serverSystemPrefersDark);
  return resolveTheme(choice, prefersDark);
}

const nextPreference: Record<ThemePreference, ThemePreference> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
};

const preferenceIcons = { system: Monitor, light: Sun, dark: Moon } as const;

/** The shell button: one press walks system, light, dark and back. */
export function ThemeToggle() {
  const choice = useThemePreference();
  const Icon = preferenceIcons[choice];
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={() => choose(nextPreference[choice])}
      className="text-muted-foreground hover:text-ink"
    >
      <Icon aria-hidden />
      <span className="sr-only">{m.theme_switch()}</span>
    </Button>
  );
}

/** The Settings picker: the same preference, named. */
export function ThemeSwitch({ id = 'theme' }: { id?: string }) {
  const choice = useThemePreference();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{m.label_theme()}</FieldLabel>
      <Select value={choice} onValueChange={(value) => choose(value as ThemePreference)}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="system">{m.theme_system()}</SelectItem>
          <SelectItem value="light">{m.theme_light()}</SelectItem>
          <SelectItem value="dark">{m.theme_dark()}</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  );
}
