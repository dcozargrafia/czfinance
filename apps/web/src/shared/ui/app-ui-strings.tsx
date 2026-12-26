import type { ReactNode } from 'react';
import { UiStringsProvider, type UiStrings } from '@dqfinance/ui/ui-strings';
import { m } from '#/shared/i18n';

const strings: UiStrings = {
  close: m.action_close,
  showOptions: m.action_show_options,
  noResults: m.label_no_results,
};

/** Gives the components of `@dqfinance/ui` their words from the app's catalog. Mounted in the root route. */
export function AppUiStrings({ children }: { children: ReactNode }) {
  return <UiStringsProvider strings={strings}>{children}</UiStringsProvider>;
}
