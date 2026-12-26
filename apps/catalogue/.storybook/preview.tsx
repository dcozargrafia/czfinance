import { m } from '@dqfinance/i18n/messages';
import { getLocale, locales, overwriteGetLocale } from '@dqfinance/i18n/runtime';
import { UiStringsProvider, type UiStrings } from '@dqfinance/ui/ui-strings';
import { definePreview } from '@storybook/react-vite';
import pseudoStates from 'storybook-addon-pseudo-states';
import './preview.css';

const strings: UiStrings = {
  close: m.action_close,
  showOptions: m.action_show_options,
  noResults: m.label_no_results,
};

type Locale = ReturnType<typeof getLocale>;

/** `html` carries the theme and the language, like in the app: the tokens read `data-theme` only there. */
function applyToDocument(theme: string, locale: Locale) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.lang = locale;
  overwriteGetLocale(() => locale);
}

export default definePreview({
  addons: [pseudoStates()],
  globalTypes: {
    theme: {
      description: 'Theme',
      toolbar: { icon: 'circlehollow', items: ['light', 'dark'], dynamicTitle: true },
    },
    locale: {
      description: 'Language of the catalog',
      toolbar: { icon: 'globe', items: [...locales], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'light', locale: 'en' },
  parameters: {
    viewport: {
      options: {
        phone: { name: 'Phone, 390 px', styles: { width: '390px', height: '844px' }, type: 'mobile' },
        desktop: { name: 'Desktop, 1440 px', styles: { width: '1440px', height: '900px' }, type: 'desktop' },
      },
    },
  },
  decorators: [
    (Story, { globals }) => {
      const { theme, locale } = globals as { theme: string; locale: Locale };
      applyToDocument(theme, locale);
      // The key remounts the story: a compiled component keeps the text it read in the other language.
      return (
        <UiStringsProvider key={`${theme}-${locale}`} strings={strings}>
          <Story />
        </UiStringsProvider>
      );
    },
  ],
});
