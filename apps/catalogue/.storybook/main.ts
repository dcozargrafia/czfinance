import { defineMain } from '@storybook/react-vite/node';

export default defineMain({
  framework: '@storybook/react-vite',
  stories: ['../src/*.stories.tsx'],
  addons: ['storybook-addon-pseudo-states'],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  // The stories are fixed specimens and docs/components.md holds the rules, so nothing reads the props.
  typescript: { reactDocgen: false },
  features: {
    controls: false,
    actions: false,
    interactions: false,
    // The page background is the theme's; Storybook's own switch would paint over it.
    backgrounds: false,
    sidebarOnboardingChecklist: false,
    menuOnboardingChecklist: false,
  },
});
