import { describe, expect, test } from 'vitest';

type StoryFile = Record<string, { run: () => Promise<void> }>;

const storyFiles = import.meta.glob<StoryFile>('./*.stories.tsx', { eager: true });
const componentFiles = Object.keys(import.meta.glob('../../../packages/ui/src/*.tsx'));

/** Paints nothing: it only hands the components their words. */
const WITHOUT_STORIES = ['ui-strings'];

const nameOf = (path: string) => path.split('/').at(-1)!.split('.')[0]!;

test('every component of @dqfinance/ui has its stories', () => {
  const inCatalogue = new Set([...Object.keys(storyFiles).map(nameOf), ...WITHOUT_STORIES]);
  const missing = componentFiles.map(nameOf).filter((name) => !inCatalogue.has(name));

  expect(componentFiles.length).toBeGreaterThan(0);
  expect(missing, 'Add apps/catalogue/src/<name>.stories.tsx for each').toEqual([]);
});

// `storybook build` only bundles: a story that throws when it paints still builds.
describe('every story renders', () => {
  for (const [path, { default: _meta, ...stories }] of Object.entries(storyFiles)) {
    test.each(Object.entries(stories))(`${nameOf(path)}: %s`, async (_name, story) => {
      await story.run();
    });
  }
});
