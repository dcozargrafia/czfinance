import { createContext, useContext, type ReactNode } from 'react';

/**
 * The few words the components say on their own. The package has no catalog and no default text: each
 * app hands over its own messages. Functions, not strings, so the text is resolved on render, in the
 * locale of that request.
 */
export type UiStrings = {
  close: () => string;
  showOptions: () => string;
  noResults: () => string;
};

const UiStringsContext = createContext<UiStrings | null>(null);

export function UiStringsProvider({ strings, children }: { strings: UiStrings; children: ReactNode }) {
  return <UiStringsContext.Provider value={strings}>{children}</UiStringsContext.Provider>;
}

/** Throws without a provider: an English fallback would reach a Spanish reader unnoticed. */
export function useUiStrings(): UiStrings {
  const strings = useContext(UiStringsContext);
  if (!strings) throw new Error('@dqfinance/ui: render the component inside <UiStringsProvider>.');
  return strings;
}
