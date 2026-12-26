import { addons } from 'storybook/manager-api';

// The addon panel has nothing to show: the stories take no args.
addons.setConfig({ layoutCustomisations: { showPanel: () => false } });
